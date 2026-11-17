// Training load: fitness (CTL), fatigue (ATL) and form (TSB) from daily TSS.
import { addDays } from './plan';

export interface LoadPoint {
  date: string;
  tss: number;
  /** Chronic training load: 42-day exponentially weighted average of TSS. */
  ctl: number;
  /** Acute training load: 7-day exponentially weighted average of TSS. */
  atl: number;
  /** Form = CTL - ATL (using the previous day's values, as TrainingPeaks does). */
  tsb: number;
  /** True for days after `today`, projected from scheduled workouts. */
  projected: boolean;
}

const CTL_DAYS = 42;
const ATL_DAYS = 7;

/**
 * Walk day by day from `from` to `to` (inclusive, ISO dates). `actual` holds recorded
 * TSS per day, `planned` the scheduled TSS per day, used only after `today`.
 */
export function loadSeries(
  actual: Record<string, number>,
  planned: Record<string, number>,
  from: string,
  to: string,
  today: string,
): LoadPoint[] {
  const out: LoadPoint[] = [];
  let ctl = 0;
  let atl = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const projected = d > today;
    const tss = projected ? (planned[d] ?? 0) : (actual[d] ?? 0);
    const tsb = ctl - atl;
    ctl += (tss - ctl) / CTL_DAYS;
    atl += (tss - atl) / ATL_DAYS;
    out.push({ date: d, tss, ctl, atl, tsb, projected });
  }
  return out;
}
