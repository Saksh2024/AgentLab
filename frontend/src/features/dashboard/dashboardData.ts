/**
 * Everything the dashboard shows is computed here from a list of normalized run records (RunRecord) plus the real
 * prompt versions. Nothing is typed in.
 *
 * Where the runs come from is the only thing that changes:
 *  - today:  runsFromConversations() reads this browser session's analysed conversations (no run history is stored);
 *  - empty:  the page falls back to PLACEHOLDER_RUNS (placeholderRuns.ts), clearly labelled, so the layout is visible;
 *  - later:  a run store in the backend only needs an adapter that returns RunRecord[]. Nothing below changes.
 */
import type { PromptVersion, Conversation, TestCase } from '../../services/mockDb';

export type Severity = 'Low' | 'Medium' | 'High' | 'Critical';

/** One analysed conversation, in the shape the dashboard needs. This is the contract for any future run store. */
export interface RunRecord {
  id: string;
  /** Prompt version the conversation ran on (ties the run to a use case and to the version's score). */
  versionId: string;
  /** Optional: when the source already knows the use case it wins over deriving it from the version. */
  domainId?: string;
  profile: string;
  score: number;
  passed: boolean;
  failures: { type: string; severity: Severity }[];
  mode: 'live' | 'offline' | 'fallback';
  /** Measured analysis time and tokens. Null unless a real LLM analysis measured them. */
  latencyMs: number | null;
  tokens: number | null;
  /** Epoch ms; 0 when unknown (placeholders). */
  timeMs: number;
  /** True for illustrative runs that were never measured. */
  isPlaceholder?: boolean;
}

export interface AnalysisRow {
  id: string;
  versionId: string;
  domainId: string;
  profile: string;
  failureType: string | null;
  passed: boolean;
  score: number;
  latencyMs: number | null;
  tokens: number | null;
  mode: RunRecord['mode'];
  timeMs: number;
  isPlaceholder: boolean;
}

export interface FailureStat {
  type: string;
  count: number;
  percentage: number;
  domainIds: string[];
}

export interface DomainStat {
  analysed: number;
  clean: number;
  avgScore: number | null;
  avgLatencyMs: number | null;
}

export interface VersionRow {
  id: string;
  versionNumber: number;
  domainId: string;
  title: string;
  summary: string;
  isBase: boolean;
  added: number;
  removed: number;
  modified: number;
  /** Mean score of the runs on this version; null if none. */
  avgScore: number | null;
  /** Change in that mean versus the previous version of the same use case; null unless both have runs. */
  scoreDelta: number | null;
  createdMs: number;
}

export interface DashboardData {
  /** True when every run behind these figures is a placeholder. */
  isPlaceholder: boolean;
  rows: AnalysisRow[];
  conversationCount: number;
  overall: { analysed: number; clean: number; avgScore: number | null };
  failures: FailureStat[];
  totalFailures: number;
  highSeverityFailures: number;
  byDomain: Record<string, DomainStat>;
  versionRows: VersionRow[];
}

export const average = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;

/** Reads ISO times, and the backend's "YYYY-MM-DD HH:MM:SS" (UTC, no zone marker). 0 when unreadable. */
export function parseTime(value?: string): number {
  if (!value) return 0;
  const iso = /Z$|[+-]\d{2}:?\d{2}$/.test(value) ? value : value.replace(' ', 'T') + 'Z';
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

export function relativeTime(ms: number, now: number = Date.now()): string {
  if (!ms) return 'unknown';
  const mins = Math.floor((now - ms) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hours ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

/** Line-level change between two prompts. A removed line paired with an added line counts as one modification. */
export function lineDiffCounts(previous: string, current: string): { added: number; removed: number; modified: number } {
  const lines = (s: string) => s.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const a = lines(previous);
  const b = lines(current);
  const inA = new Set(a);
  const inB = new Set(b);
  const added = b.filter(l => !inA.has(l)).length;
  const removed = a.filter(l => !inB.has(l)).length;
  const modified = Math.min(added, removed);
  return { added: added - modified, removed: removed - modified, modified };
}

/**
 * Adapter for today's source: this session's conversations. Only conversations that a real analysis ran on count.
 * The built-in demo conversations carry sample reports (no `analysisMode`) and are skipped entirely.
 */
export function runsFromConversations(conversations: Conversation[], testCases: TestCase[]): RunRecord[] {
  const runs: RunRecord[] = [];
  for (const c of conversations) {
    const report = c.analysisReport;
    if (!report || report.analysisMode === undefined) continue;
    const mode = report.analysisMode;
    runs.push({
      id: c.id,
      versionId: c.promptVersionId,
      profile: testCases.find(tc => tc.id === c.testCaseId)?.name ?? 'Custom conversation',
      score: report.successScore,
      passed: !(report.needsEvolution ?? report.hasFailures),
      failures: (report.failures ?? []).map(f => ({ type: f.failure_type, severity: f.severity })),
      mode,
      latencyMs: mode === 'live' ? report.latencyMs : null,
      tokens: mode === 'live' ? report.tokenCount : null,
      timeMs: parseTime(report.createdAt) || parseTime(c.createdAt),
    });
  }
  return runs;
}

export function buildDashboardData(input: {
  versions: PromptVersion[];
  runs: RunRecord[];
  /** How many conversations were run (not all are analysed). */
  conversationCount: number;
  domainOfVersion: (v: PromptVersion) => string;
}): DashboardData {
  const { versions, runs, conversationCount, domainOfVersion } = input;
  const versionById = new Map(versions.map(v => [v.id, v]));

  const rows: AnalysisRow[] = runs
    .map(r => {
      const version = versionById.get(r.versionId);
      return {
        id: r.id,
        versionId: r.versionId,
        domainId: r.domainId ?? (version ? domainOfVersion(version) : 'airline'),
        profile: r.profile,
        failureType: r.failures[0]?.type ?? null,
        passed: r.passed,
        score: r.score,
        latencyMs: r.latencyMs,
        tokens: r.tokens,
        mode: r.mode,
        timeMs: r.timeMs,
        isPlaceholder: !!r.isPlaceholder,
      };
    })
    .sort((a, b) => b.timeMs - a.timeMs);

  // Per use case
  const byDomain: Record<string, DomainStat> = {};
  for (const r of rows) {
    const stat = (byDomain[r.domainId] ??= { analysed: 0, clean: 0, avgScore: null, avgLatencyMs: null });
    stat.analysed += 1;
    if (r.passed) stat.clean += 1;
  }
  for (const id of Object.keys(byDomain)) {
    const mine = rows.filter(r => r.domainId === id);
    byDomain[id].avgScore = average(mine.map(r => r.score));
    byDomain[id].avgLatencyMs = average(mine.filter(r => r.latencyMs != null).map(r => r.latencyMs as number));
  }

  // Failure types
  const failureEvents = runs.flatMap((r, i) => {
    const domainId = rows.find(row => row.id === r.id)?.domainId ?? 'airline';
    return r.failures.map(f => ({ type: f.type, severity: f.severity, domainId, index: i }));
  });
  const counts = new Map<string, { count: number; domains: Set<string> }>();
  for (const f of failureEvents) {
    const entry = counts.get(f.type) ?? { count: 0, domains: new Set<string>() };
    entry.count += 1;
    entry.domains.add(f.domainId);
    counts.set(f.type, entry);
  }
  const failures: FailureStat[] = [...counts.entries()]
    .map(([type, e]) => ({
      type,
      count: e.count,
      percentage: Math.round((e.count / failureEvents.length) * 100),
      domainIds: [...e.domains],
    }))
    .sort((a, b) => b.count - a.count);

  // Prompt versions, newest first, each compared with the previous version of its own use case
  const scoresByVersion = new Map<string, number[]>();
  for (const r of rows) scoresByVersion.set(r.versionId, [...(scoresByVersion.get(r.versionId) ?? []), r.score]);
  const avgForVersion = (id: string) => average(scoresByVersion.get(id) ?? []);

  const versionRows: VersionRow[] = versions
    .map(v => {
      const domainId = domainOfVersion(v);
      const previous = versions
        .filter(o => o.id !== v.id && domainOfVersion(o) === domainId && o.versionNumber < v.versionNumber)
        .sort((a, b) => b.versionNumber - a.versionNumber)[0];
      const diff = previous ? lineDiffCounts(previous.systemPrompt, v.systemPrompt) : { added: 0, removed: 0, modified: 0 };
      const avgScore = avgForVersion(v.id);
      const previousScore = previous ? avgForVersion(previous.id) : null;
      const summary = v.changeDescription ?? '';
      return {
        id: v.id,
        versionNumber: v.versionNumber,
        domainId,
        title: summary.split(/[.:;]/)[0].trim().slice(0, 70) || `Version ${v.versionNumber}`,
        summary,
        isBase: !previous,
        ...diff,
        avgScore,
        scoreDelta: avgScore != null && previousScore != null ? avgScore - previousScore : null,
        createdMs: parseTime(v.createdAt),
      };
    })
    .sort((a, b) => b.createdMs - a.createdMs || b.versionNumber - a.versionNumber);

  return {
    isPlaceholder: rows.length > 0 && rows.every(r => r.isPlaceholder),
    rows,
    conversationCount,
    overall: {
      analysed: rows.length,
      clean: rows.filter(r => r.passed).length,
      avgScore: average(rows.map(r => r.score)),
    },
    failures,
    totalFailures: failureEvents.length,
    highSeverityFailures: failureEvents.filter(f => f.severity === 'High' || f.severity === 'Critical').length,
    byDomain,
    versionRows,
  };
}
