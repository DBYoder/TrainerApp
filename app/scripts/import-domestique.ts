/**
 * Convert the Domestique ZWO library into src/data/library.json.
 *
 *   npx tsx scripts/import-domestique.ts <path-to>/domestique/src/workouts
 *
 * Source: https://github.com/platypus45/domestique (Apache-2.0). Run on a checkout
 * of that repo; see src/data/LICENSE-domestique and NOTICE-domestique.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { computeMetrics } from '../src/core/workout';
import type { Workout } from '../src/core/workout';
import { parseZwo } from '../src/core/zwo';

const dir = resolve(process.argv[2] ?? '');
if (!process.argv[2] || !existsSync(dir)) {
  console.error('usage: tsx scripts/import-domestique.ts <domestique/src/workouts>');
  process.exit(1);
}

// Third-party files carry their own upstream licence in a manifest.
const manifestPath = join(dir, '.github_imports_manifest.json');
const thirdParty = new Map<string, { repo: string; license: string }>();
if (existsSync(manifestPath)) {
  for (const m of JSON.parse(readFileSync(manifestPath, 'utf8'))) {
    thirdParty.set(m.imported_filename, { repo: m.source_repo, license: m.source_license });
  }
}

const CATEGORY: Array<[RegExp, string]> = [
  [/^recovery/, 'recovery'],
  [/^(endurance|z2)/, 'endurance'],
  [/^tempo/, 'tempo'],
  [/^sweet/, 'sweet spot'],
  [/^(threshold|supra|ftp)/, 'threshold'],
  [/^(vo2)/, 'vo2max'],
  [/^anaerobic/, 'anaerobic'],
  [/^(sprint|neuromuscular)/, 'sprint'],
  [/^over/, 'over-under'],
  [/^pyramid/, 'pyramid'],
];

const files = readdirSync(dir).filter((f) => f.endsWith('.zwo')).sort();
const seen = new Map<string, string>();
const out: Workout[] = [];
let skipped = 0;
let dupes = 0;

for (const file of files) {
  const parsed = parseZwo(readFileSync(join(dir, file), 'utf8'));
  if (!parsed) { skipped++; continue; }
  const hash = createHash('sha1').update(JSON.stringify(parsed.blocks)).digest('hex');
  if (seen.has(hash)) { dupes++; continue; }
  seen.set(hash, file);

  const id = basename(file, '.zwo');
  const cat = CATEGORY.find(([re]) => re.test(id))?.[1];
  const m = computeMetrics(parsed.blocks);
  const tp = thirdParty.get(file);
  out.push({
    id: `lib-${id}`,
    name: parsed.name || id,
    description: parsed.description,
    tags: cat ? [cat] : [],
    source: tp ? `${tp.repo} (${tp.license})` : 'Domestique Library (Apache-2.0)',
    metrics: { durationSec: m.durationSec, intensityFactor: +m.intensityFactor.toFixed(3), tss: +m.tss.toFixed(1) },
    blocks: parsed.blocks,
  });
}

const target = resolve(import.meta.dirname, '../src/data/library.json');
mkdirSync(resolve(target, '..'), { recursive: true });
writeFileSync(target, JSON.stringify(out));
console.log(`files ${files.length}, imported ${out.length}, duplicates ${dupes}, skipped ${skipped}`);
console.log(`wrote ${target} (${(JSON.stringify(out).length / 1e6).toFixed(2)} MB)`);
