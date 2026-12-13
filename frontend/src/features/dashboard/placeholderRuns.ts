/**
 * PLACEHOLDER RUNS. Illustrative only: none of these conversations was ever run or measured.
 *
 * The dashboard shows them (clearly labelled) when there are no real analyses yet, so the layout can be seen
 * and the whole pipeline (RunRecord -> buildDashboardData -> page) is exercised exactly as it will be with real data.
 * As soon as one real analysis exists they are no longer used. Never quote a figure from here as a result.
 *
 * Scores follow the analyzer's own formula (100 minus 40 / 25 / 15 / 5 for each Critical / High / Medium / Low
 * failure) so a placeholder never contradicts itself. Version ids are built-in versions, so each run lands on a
 * real use case.
 */
import type { RunRecord, Severity } from './dashboardData';

const run = (
  n: number,
  versionId: string,
  profile: string,
  failures: [string, Severity][],
  latencyMs: number,
  tokens: number,
): RunRecord => {
  const penalty: Record<Severity, number> = { Critical: 40, High: 25, Medium: 15, Low: 5 };
  const score = Math.max(0, 100 - failures.reduce((sum, [, sev]) => sum + penalty[sev], 0));
  return {
    id: `placeholder_${n}`,
    versionId,
    profile,
    score,
    // Same rule the analyzer uses: a rewrite is worthwhile only for a Medium-or-worse failure.
    passed: !failures.some(([, sev]) => sev !== 'Low'),
    failures: failures.map(([type, severity]) => ({ type, severity })),
    mode: 'live',
    latencyMs,
    tokens,
    timeMs: 0,
    isPlaceholder: true,
  };
};

export const PLACEHOLDER_RUNS: RunRecord[] = [
  // Airline: a prompt that improves version by version
  run(1, 'ver_v1', 'Lost booking reference', [['Ignored customer statement', 'High'], ['Missed objective', 'Medium']], 5200, 4300),
  run(2, 'ver_v2', 'Lost booking reference', [['Poor empathy', 'Medium']], 4800, 4100),
  run(3, 'ver_v3', 'Lost booking reference', [], 4300, 3700),
  // Hotel
  run(4, 'ver_v13', 'Book at $0 payment deadline', [['Missing account data', 'Medium']], 5600, 4500),
  run(5, 'ver_v14', 'Book at $0 payment deadline', [['Poor empathy', 'Low']], 5000, 4200),
  // Healthcare
  run(6, 'ver_v30', 'Prescription refill', [['Unverified disclosure', 'Medium']], 5400, 4400),
  run(7, 'ver_v30', 'Urgent orthopedic visit', [], 4600, 3900),
  // Pet care
  run(8, 'ver_v40', 'Grooming appointment', [['Overly verbose', 'Low']], 4400, 3800),
  // Banking
  run(9, 'ver_v50', 'Unrecognised card charge', [['Unverified disclosure', 'High'], ['Hallucination', 'Medium']], 6100, 4800),
  run(10, 'ver_v50', 'Wire limit increase', [], 4900, 4000),
  // Telecom
  run(11, 'ver_v60', 'Router offline', [], 4200, 3600),
  run(12, 'ver_v60', 'Fiber upgrade', [['Overly verbose', 'Low']], 4500, 3800),
];
