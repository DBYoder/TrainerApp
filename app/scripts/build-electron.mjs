// Bundle the Electron main process and preload script into dist-electron/.
import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', target: 'node24', format: 'cjs', external: ['electron'], logLevel: 'info' };
await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.cjs' });
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.cjs' });
