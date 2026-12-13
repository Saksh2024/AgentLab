import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../../../store/useAppStore';
import { DOMAINS_CONFIG, detectDomainFromPrompt, getDomainCustomerProfiles, mockConversations } from '../../../services/mockDb';
import { buildDashboardData, relativeTime, runsFromConversations } from '../dashboardData';
import { PLACEHOLDER_RUNS } from '../placeholderRuns';
import { 
  GitCommit,
  Play,
  TrendingUp,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Sparkles,
  ArrowUpRight,
  Activity,
  FileCode,
  AlertTriangle,
  ChevronRight,
  Terminal,
  BarChart3,
  Building2,
  Plane,
  HeartPulse,
  PawPrint,
  CreditCard,
  Wifi,
  Layers,
  ArrowRight
} from 'lucide-react';

// --- Display models. Every number on this page is computed from app state in ../dashboardData.ts. ---
interface PromptVersionItem {
  id: string;
  versionNumber: number;
  title: string;
  domainName: string;
  domainBadgeClass: string;
  timestamp: string;
  summary: string;
  isBase: boolean;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  /** Mean analyzer score of this session's analyses on the version, or null. */
  avgScore: number | null;
  /** Text for the score change versus the previous version of the same use case. */
  scoreGain: string;
}

// Only how each use case looks (icon, colours) and which guardrails its prompt covers. No measured values live here.
interface DomainHealthItem {
  id: string;
  name: string;
  category: string;
  icon: any;
  color: string;
  badgeBg: string;
  badgeText: string;
  borderClass: string;
  guardrails: string[];
}

// ─── 6 PRODUCTION ENTERPRISE DOMAINS OVERVIEW ─────────────────────────────────
const PRODUCTION_DOMAINS: DomainHealthItem[] = [
  {
    id: 'hotel',
    name: 'Hotel Stay & Booking Support',
    category: 'Travel & Hospitality Concierge',
    icon: Building2,
    color: 'text-purple-400',
    badgeBg: 'bg-purple-500/15 border-purple-500/30',
    badgeText: 'text-purple-300',
    borderClass: 'hover:border-purple-500/50',
    guardrails: ['Book at $0 Holds', 'Free Cancellation Window', 'Pay Later Preservation', '24/7 Keyless Entry']
  },
  {
    id: 'airline',
    name: 'Airlines Support (SwiftAir)',
    category: 'Aviation & Passenger Care',
    icon: Plane,
    color: 'text-blue-400',
    badgeBg: 'bg-blue-500/15 border-blue-500/30',
    badgeText: 'text-blue-300',
    borderClass: 'hover:border-blue-500/50',
    guardrails: ['6-Digit PNR Lookup', 'Phone/Name Fallback', 'Rebooking Pipeline', 'Anti-Hallucination Refund']
  },
  {
    id: 'healthcare',
    name: 'Healthcare & Clinical Intake',
    category: 'Clinical Care Coordination',
    icon: HeartPulse,
    color: 'text-emerald-400',
    badgeBg: 'bg-emerald-500/15 border-emerald-500/30',
    badgeText: 'text-emerald-300',
    borderClass: 'hover:border-emerald-500/50',
    guardrails: ['HIPAA Confidentiality', 'Dr. Reed Orthopedic Intake', 'Insurance Verification', '911 Emergency Safeguard']
  },
  {
    id: 'pet_care',
    name: 'Pet Care & Veterinary Emergency',
    category: 'Pet Care Concierge & Triage',
    icon: PawPrint,
    color: 'text-amber-400',
    badgeBg: 'bg-amber-500/15 border-amber-500/30',
    badgeText: 'text-amber-300',
    borderClass: 'hover:border-amber-500/50',
    guardrails: ['Rabies/Bordetella Verification', 'Full Groom Packages', 'Anxiety Gentle Care', '24/7 Poison Triage']
  },
  {
    id: 'banking',
    name: 'Banking & Fraud Dispute Support',
    category: 'Financial Services & Security',
    icon: CreditCard,
    color: 'text-indigo-400',
    badgeBg: 'bg-indigo-500/15 border-indigo-500/30',
    badgeText: 'text-indigo-300',
    borderClass: 'hover:border-indigo-500/50',
    guardrails: ['Instant Card Freeze', '$450 Dispute #FD-8942', '$25k Wire Elevation', '2FA Mobile Push']
  },
  {
    id: 'telecom',
    name: 'Technical Support & Telecom',
    category: 'Broadband Infrastructure Support',
    icon: Wifi,
    color: 'text-cyan-400',
    badgeBg: 'bg-cyan-500/15 border-cyan-500/30',
    badgeText: 'text-cyan-300',
    borderClass: 'hover:border-cyan-500/50',
    guardrails: ['Optical Red Light Diagnostics', '30s Power-Cycle Protocol', 'Field Tech Ticket #TC-7710', '1 Gbps Gigabit Upgrades']
  }
];

// ─── MULTI-DOMAIN RECENT TRANSCRIPT ANALYSES ─────────────────────────────────
/** Marks anything that comes from placeholder runs rather than measured ones. */
const PlaceholderTag: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border border-dashed border-amber-500/50 bg-amber-500/5 text-amber-400 uppercase tracking-wider shrink-0 ${className}`}>
    Placeholder
  </span>
);

const DOMAIN_BADGE: Record<string, string> = {
  hotel: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
  airline: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  healthcare: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  pet_care: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  banking: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20',
  telecom: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
};
const FAILURE_COLORS = [
  { bar: 'bg-rose-500', text: 'text-rose-400' },
  { bar: 'bg-amber-500', text: 'text-amber-400' },
  { bar: 'bg-yellow-500', text: 'text-yellow-400' },
  { bar: 'bg-indigo-500', text: 'text-indigo-400' },
];
const VERSION_BAR_COLORS = ['bg-emerald-500', 'bg-indigo-500', 'bg-purple-500', 'bg-blue-500', 'bg-cyan-500'];
const gainClass = (text: string) =>
  text.startsWith('+') ? 'text-emerald-400' : text.startsWith('-') ? 'text-rose-400' : 'text-zinc-500';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { versions, conversations, testCases, selectDomain } = useAppStore();
  const [selectedDomainFilter, setSelectedDomainFilter] = useState<string>('all');

  // Real figures come from this session's analysed conversations. With none yet, labelled placeholder runs go through
  // the exact same pipeline, so the layout is visible and a future run store only has to supply RunRecord[].
  const sampleIds = useMemo(() => new Set(mockConversations.map(c => c.id)), []);
  const realRuns = useMemo(() => runsFromConversations(conversations, testCases), [conversations, testCases]);
  const realConversationCount = conversations.filter(c => !sampleIds.has(c.id)).length;
  const showPlaceholder = realRuns.length === 0;
  const data = useMemo(
    () => buildDashboardData({
      versions,
      runs: showPlaceholder ? PLACEHOLDER_RUNS : realRuns,
      conversationCount: showPlaceholder ? PLACEHOLDER_RUNS.length : realConversationCount,
      domainOfVersion: v => detectDomainFromPrompt(v.systemPrompt, v.promptId),
    }),
    [versions, showPlaceholder, realRuns, realConversationCount]
  );

  const domainName = (id: string) => DOMAINS_CONFIG.find(d => d.id === id)?.shortName ?? id;
  const badgeFor = (id: string) => DOMAIN_BADGE[id] ?? DOMAIN_BADGE.airline;

  const filteredRows = selectedDomainFilter === 'all'
    ? data.rows
    : data.rows.filter(r => r.domainId === selectedDomainFilter);

  const domainStats = (domainId: string) => {
    const inDomain = versions
      .filter(v => detectDomainFromPrompt(v.systemPrompt, v.promptId) === domainId)
      .sort((a, b) => b.versionNumber - a.versionNumber);
    const measured = data.byDomain[domainId];
    return {
      activeVersion: inDomain[0] ? `v${inDomain[0].versionNumber}` : 'n/a',
      personas: getDomainCustomerProfiles(undefined, domainId).length,
      analysed: measured?.analysed ?? 0,
      clean: measured?.clean ?? 0,
      avgScore: measured?.avgScore ?? null,
      avgLatencyMs: measured?.avgLatencyMs ?? null,
    };
  };

  const totalPersonas = DOMAINS_CONFIG.reduce((sum, d) => sum + getDomainCustomerProfiles(undefined, d.id).length, 0);
  const useCasesWithVersions = DOMAINS_CONFIG.filter(d =>
    versions.some(v => detectDomainFromPrompt(v.systemPrompt, v.promptId) === d.id)
  ).length;

  const displayVersions: PromptVersionItem[] = data.versionRows.slice(0, 5).map(v => ({
    id: v.id,
    versionNumber: v.versionNumber,
    title: v.title,
    domainName: domainName(v.domainId),
    domainBadgeClass: badgeFor(v.domainId),
    timestamp: relativeTime(v.createdMs),
    summary: v.summary,
    isBase: v.isBase,
    addedCount: v.added,
    removedCount: v.removed,
    modifiedCount: v.modified,
    avgScore: v.avgScore,
    scoreGain: v.isBase
      ? 'First version'
      : showPlaceholder
        ? '-'
        : v.scoreDelta != null
          ? `${v.scoreDelta >= 0 ? '+' : ''}${v.scoreDelta.toFixed(1)} pts`
          : 'no score yet',
  }));
  const anyVersionScored = displayVersions.some(v => v.avgScore != null);

  const handleLaunchDomainSimulator = (domain: DomainHealthItem) => {
    selectDomain(domain.id);
    navigate('/simulator');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#09090b] text-zinc-100 p-8">
      <div className="max-w-7xl mx-auto space-y-8">
        
        {/* ─── Top SaaS Banner & Welcome ────────────────────────── */}
        <div className="relative overflow-hidden rounded-2xl border border-zinc-800/80 bg-gradient-to-r from-[#0d0d12] via-[#0f0f17] to-[#12121d] p-8 shadow-2xl">
          <div className="absolute -top-24 -right-24 w-96 h-96 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-mono font-semibold bg-indigo-500/15 text-indigo-400 border border-indigo-500/25">
                <Sparkles className="w-3 h-3" />
                6 USE CASES CONFIGURED
              </div>
              <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-white">
                Multi-Domain AI Voice Agent Studio
              </h1>
              <p className="text-sm text-zinc-400 max-w-2xl">
                Prompt versions, simulated customer conversations and transcript analysis across 6 use cases. Figures come from this session's analysed conversations; until there are any, clearly marked placeholders show the layout.
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                onClick={() => navigate('/simulator')}
                className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-750 text-xs font-semibold text-zinc-200 flex items-center gap-2 transition-all cursor-pointer shadow-sm"
              >
                <Play className="w-3.5 h-3.5 text-indigo-400" />
                Open Simulator Deck
              </button>
              <button
                onClick={() => navigate('/studio')}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-2 transition-all cursor-pointer shadow-lg shadow-indigo-600/20"
              >
                <Terminal className="w-3.5 h-3.5" />
                Compiler Studio
              </button>
            </div>
          </div>
        </div>

        {showPlaceholder && (
          <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 px-5 py-3.5 flex items-start gap-3">
            <PlaceholderTag className="mt-0.5" />
            <p className="text-xs text-amber-200/90 leading-relaxed">
              No run data yet, so the sections tagged <strong>Placeholder</strong> show illustrative figures that were never measured.
              They go through the same pipeline as real data and are replaced the moment a conversation is analysed
              (today from this browser session; a backend run store only needs to supply the same run records).
              Prompt versions, version diffs and persona counts are real either way.
            </p>
          </div>
        )}

        {/* ─── 4 Top KPI Metric Cards (computed from app state) ──── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">

          <div className="border border-zinc-850 bg-[#0d0d10] hover:border-zinc-750 transition-all rounded-2xl p-6 relative overflow-hidden group">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Prompt Registry</span>
              <div className="w-9 h-9 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                <GitCommit className="w-4.5 h-4.5" />
              </div>
            </div>
            <div className="mt-4 flex items-baseline justify-between">
              <div>
                <span className="text-3xl font-extrabold text-white tracking-tight">{versions.length}</span>
                <span className="ml-2 text-xs text-zinc-500">versions</span>
              </div>
              <span className="text-xs font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">
                {useCasesWithVersions} use cases
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 mt-2">
              Saved prompt versions across the use cases, from the backend registry
            </p>
          </div>

          <div className="border border-zinc-850 bg-[#0d0d10] hover:border-zinc-750 transition-all rounded-2xl p-6 relative overflow-hidden group">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-2">Conversations Run {showPlaceholder && <PlaceholderTag />}</span>
              <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                <Play className="w-4.5 h-4.5" />
              </div>
            </div>
            <div className="mt-4 flex items-baseline justify-between">
              <div>
                <span className="text-3xl font-extrabold text-white tracking-tight">{data.conversationCount}</span>
                <span className="ml-2 text-xs text-zinc-500">{showPlaceholder ? 'illustrative' : 'this session'}</span>
              </div>
              <span className="text-xs font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">
                {data.overall.analysed} analysed
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 mt-2">
              Simulator conversations in this browser session. Run history is not stored, so this resets when the page reloads.
            </p>
          </div>

          <div className="border border-zinc-850 bg-[#0d0d10] hover:border-zinc-750 transition-all rounded-2xl p-6 relative overflow-hidden group">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-2">Avg Analyzer Score {showPlaceholder && <PlaceholderTag />}</span>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                <TrendingUp className="w-4.5 h-4.5" />
              </div>
            </div>
            <div className="mt-4 flex items-baseline justify-between">
              <div>
                <span className={`text-3xl font-extrabold tracking-tight ${data.overall.avgScore == null ? 'text-zinc-500' : 'text-emerald-400'}`}>
                  {data.overall.avgScore == null ? 'n/a' : `${data.overall.avgScore.toFixed(1)}%`}
                </span>
                <span className="ml-2 text-xs text-zinc-500">mean</span>
              </div>
              <span className="text-xs font-mono font-bold text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded-md border border-indigo-500/20">
                {data.overall.analysed === 0 ? 'no analyses' : `${data.overall.clean}/${data.overall.analysed} clean`}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 mt-2">
              Mean score of this session's analyses (100 minus a penalty per failure by severity). n/a until a conversation is analysed.
            </p>
          </div>

          <div className="border border-zinc-850 bg-[#0d0d10] hover:border-zinc-750 transition-all rounded-2xl p-6 relative overflow-hidden group">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-2">Top Failure Mode {showPlaceholder && <PlaceholderTag />}</span>
              <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                <ShieldAlert className="w-4.5 h-4.5" />
              </div>
            </div>
            <div className="mt-4">
              <span className={`text-lg font-bold tracking-tight block truncate ${data.failures[0] ? 'text-white' : 'text-zinc-500'}`}>
                {data.failures[0]?.type ?? 'None recorded'}
              </span>
              <div className="flex items-center justify-between mt-1.5">
                <span className="text-xs text-rose-400 font-semibold">
                  {data.failures[0] ? `${data.failures[0].count} of ${data.totalFailures} failures` : 'No failures recorded'}
                </span>
                <span className="text-[10px] font-mono text-zinc-500">{data.highSeverityFailures} high/critical</span>
              </div>
            </div>
          </div>
        </div>

        {/* ─── 6 PRODUCTION DOMAINS COVERAGE MATRIX ───────────────── */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-850 pb-3">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-400" />
                Use Case Matrix {showPlaceholder && <PlaceholderTag />}
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Newest prompt version and test personas (real), plus analysis results per use case (placeholder until a conversation is analysed)
              </p>
            </div>
            <span className="text-[11px] font-mono text-zinc-500">
              {totalPersonas} test personas • {showPlaceholder ? 'no analyses yet' : `${data.overall.analysed} analyses this session`}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {PRODUCTION_DOMAINS.map((domain) => {
              const IconComp = domain.icon;
              const stat = domainStats(domain.id);
              return (
                <div
                  key={domain.id}
                  className={`border border-zinc-850 bg-[#0c0c0e] rounded-2xl p-5 flex flex-col justify-between transition-all group ${domain.borderClass}`}
                >
                  <div className="space-y-4">
                    {/* Domain Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0 ${domain.color}`}>
                          <IconComp className="w-5 h-5" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-zinc-100 group-hover:text-white transition-colors">
                            {domain.name}
                          </h3>
                          <span className="text-[11px] text-zinc-500 block">
                            {domain.category}
                          </span>
                        </div>
                      </div>

                      <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${domain.badgeBg} ${domain.badgeText}`}>
                        {stat.activeVersion}
                      </span>
                    </div>

                    {/* Stats Metrics Grid */}
                    <div className="grid grid-cols-3 gap-2 bg-zinc-950/70 rounded-xl p-2.5 border border-zinc-850/80 text-center font-mono">
                      <div>
                        <span className="text-[10px] text-zinc-500 block">Personas</span>
                        <span className="text-xs font-bold text-emerald-400">{stat.personas}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-zinc-500 block">Avg Score</span>
                        <span className="text-xs font-bold text-white">{stat.avgScore == null ? 'n/a' : `${stat.avgScore.toFixed(1)}%`}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-zinc-500 block">Latency</span>
                        <span className="text-xs font-bold text-zinc-300">{stat.avgLatencyMs == null ? 'n/a' : `${Math.round(stat.avgLatencyMs)}ms`}</span>
                      </div>
                    </div>

                    {/* Domain Guardrail Badges */}
                    <div className="space-y-1.5">
                      <span className="text-[10px] uppercase font-semibold tracking-wider text-zinc-500 block">
                        Prompt guardrails
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {domain.guardrails.map((g, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-400 font-sans"
                          >
                            {g}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Launch Simulator Button */}
                  <div className="pt-4 mt-4 border-t border-zinc-850/80 flex items-center justify-between">
                    <span className={`text-[11px] font-mono flex items-center gap-1 ${stat.analysed > 0 && stat.clean === stat.analysed ? 'text-emerald-400' : 'text-zinc-500'}`}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {stat.analysed === 0 ? 'No analyses yet' : `${stat.clean}/${stat.analysed} analyses clean`}
                    </span>
                    <button
                      onClick={() => handleLaunchDomainSimulator(domain)}
                      className="text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1 transition-colors group-hover:text-indigo-400 cursor-pointer"
                    >
                      Test in Simulator <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ─── Middle Section: Analytics Charts & Failure Breakdown ─── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* Left 2 Cols: Prompt Evolution Accuracy Gain Over Time */}
          <div className="lg:col-span-2 border border-zinc-850 bg-[#0c0c0e] rounded-2xl p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-zinc-850 pb-4">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-indigo-400" />
                  Analyzer Score by Prompt Version {showPlaceholder && <PlaceholderTag />}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Mean analyzer score of the analyses run on each version. A version with no analysis shows n/a.
                </p>
              </div>
              <button
                onClick={() => navigate('/evolution')}
                className="text-xs text-indigo-400 hover:text-indigo-300 font-medium flex items-center gap-1 transition-colors"
              >
                Explore Evolution Timeline <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Visual Bar / Progression Chart */}
            <div className="space-y-4 pt-2">
              {!showPlaceholder && !anyVersionScored && (
                <p className="text-xs text-zinc-500">
                  No analyses yet this session. Run a conversation in the Simulator, then analyse it in the Quality Analyzer and its version gets a bar here.
                </p>
              )}
              {displayVersions.slice(0, 5).map((item, idx) => {
                return (
                  <div key={item.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-zinc-200">v{item.versionNumber} {idx === 0 ? '(Latest)' : ''}</span>
                        <span className={`text-[9px] font-mono px-1.5 py-0.2 rounded border ${item.domainBadgeClass}`}>
                          {item.domainName}
                        </span>
                        <span className="text-[11px] text-zinc-500 hidden sm:inline truncate max-w-sm">— {item.title}</span>
                      </div>
                      <div className="flex items-center gap-2 font-mono shrink-0">
                        <span className={`text-[11px] ${gainClass(item.scoreGain)}`}>{item.scoreGain}</span>
                        <span className={`font-extrabold text-sm ${item.avgScore == null ? 'text-zinc-600' : 'text-white'}`}>
                          {item.avgScore == null ? 'n/a' : `${item.avgScore.toFixed(1)}%`}
                        </span>
                      </div>
                    </div>
                    <div className="w-full bg-zinc-900 rounded-full h-2.5 overflow-hidden border border-zinc-800">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${VERSION_BAR_COLORS[idx] || 'bg-zinc-600'}`}
                        style={{ width: `${item.avgScore ?? 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right 1 Col: Failure Type Distribution */}
          <div className="border border-zinc-850 bg-[#0c0c0e] rounded-2xl p-6 flex flex-col justify-between space-y-6">
            <div>
              <div className="border-b border-zinc-850 pb-4 mb-4">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                  Most Common Failure Types {showPlaceholder && <PlaceholderTag />}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Failure categories found by analyses, with how many times each occurred
                </p>
              </div>

              <div className="space-y-4">
                {data.failures.length === 0 && (
                  <p className="text-xs text-zinc-500">
                    No failures recorded. Analyse a conversation in the Quality Analyzer and any failures it finds are counted here.
                  </p>
                )}
                {data.failures.slice(0, 4).map((fail, idx) => {
                  const color = FAILURE_COLORS[idx % FAILURE_COLORS.length];
                  return (
                    <div key={fail.type} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <div className="min-w-0 pr-2">
                          <span className="font-semibold text-zinc-300 block truncate">{fail.type}</span>
                          <span className="text-[10px] text-zinc-500 font-mono">Seen in: {fail.domainIds.map(domainName).join(', ')}</span>
                        </div>
                        <span className={`font-mono font-bold shrink-0 ${color.text}`}>
                          {fail.percentage}% <span className="text-zinc-600 font-normal">({fail.count})</span>
                        </span>
                      </div>
                      <div className="w-full bg-zinc-900 rounded-full h-2 overflow-hidden border border-zinc-800/80">
                        <div className={`h-full rounded-full ${color.bar}`} style={{ width: `${fail.percentage}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-indigo-500/20 bg-indigo-500/5 text-xs text-zinc-400 flex items-center justify-between">
              <span>Auto-evolve system prompt to resolve failures</span>
              <button
                onClick={() => navigate('/analyzer')}
                className="text-indigo-400 hover:text-indigo-300 font-semibold flex items-center gap-1 transition-colors"
              >
                Analyze Now <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* ─── Bottom Section: Recent Prompt Versions & Multi-Domain Analyses ─── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* Recent Prompt Versions Table */}
          <div className="border border-zinc-850 bg-[#0c0c0e] rounded-2xl p-6 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-850 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <GitCommit className="w-4 h-4 text-indigo-400" />
                    Recent Prompt Versions
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Latest compiled & evolved system instructions across domains
                  </p>
                </div>
                <button
                  onClick={() => navigate('/evolution')}
                  className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 flex items-center gap-1 transition-colors cursor-pointer"
                >
                  View All ({versions.length}) <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-3">
                {displayVersions.map((ver, idx) => (
                  <div
                    key={ver.id}
                    onClick={() => navigate('/evolution')}
                    className="p-3.5 rounded-xl border border-zinc-850 bg-zinc-950/60 hover:border-zinc-750 hover:bg-zinc-900/60 transition-all cursor-pointer flex items-start justify-between gap-3 group"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-zinc-200 group-hover:text-white transition-colors">
                          v{ver.versionNumber} — {ver.title}
                        </span>
                        <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${ver.domainBadgeClass}`}>
                          {ver.domainName}
                        </span>
                        {idx === 0 && (
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 font-semibold">
                            LATEST
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-400 truncate">{ver.summary}</p>
                      
                      {/* Diff Badge Counters */}
                      <div className="flex items-center gap-2 pt-1 font-mono text-[10px]">
                        {ver.isBase && (
                          <span className="text-zinc-400 bg-zinc-800/60 px-1.5 py-0.5 rounded border border-zinc-700/60">
                            first version of this use case
                          </span>
                        )}
                        {ver.addedCount > 0 && (
                          <span className="text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                            +{ver.addedCount} added
                          </span>
                        )}
                        {ver.removedCount > 0 && (
                          <span className="text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20">
                            -{ver.removedCount} removed
                          </span>
                        )}
                        {ver.modifiedCount > 0 && (
                          <span className="text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20">
                            ~{ver.modifiedCount} modified
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className={`text-xs font-bold block font-mono ${gainClass(ver.scoreGain)}`}>
                        {ver.scoreGain}
                      </span>
                      <span className="text-[10px] text-zinc-500 font-mono">
                        {ver.timestamp}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              onClick={() => navigate('/studio')}
              className="w-full mt-5 py-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 text-xs font-semibold text-zinc-300 hover:text-white transition-colors flex items-center justify-center gap-2"
            >
              <Terminal className="w-3.5 h-3.5 text-indigo-400" />
              Open Prompt Studio
            </button>
          </div>

          {/* Multi-Domain Recent Transcript Analyses Table */}
          <div className="border border-zinc-850 bg-[#0c0c0e] rounded-2xl p-6 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-zinc-850 pb-3 gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-400" />
                    Recent Transcript Analyses {showPlaceholder && <PlaceholderTag />}
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Analyses from this session. With none yet, rows marked Placeholder show the layout.
                  </p>
                </div>
                <button
                  onClick={() => navigate('/analyzer')}
                  className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 flex items-center gap-1 transition-colors"
                >
                  View In Analyzer <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Domain Filter Pills */}
              <div className="flex flex-wrap gap-1.5 pb-1">
                {[
                  { id: 'all', label: 'All use cases' },
                  { id: 'hotel', label: 'Hotel' },
                  { id: 'airline', label: 'Airlines' },
                  { id: 'healthcare', label: 'Healthcare' },
                  { id: 'pet_care', label: 'Pet Care' },
                  { id: 'banking', label: 'Banking' },
                  { id: 'telecom', label: 'Telecom' },
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setSelectedDomainFilter(tab.id)}
                    className={`text-[10px] font-mono px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                      selectedDomainFilter === tab.id
                        ? 'bg-indigo-600 border-indigo-500 text-white font-bold'
                        : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* List of Transcript Analyses */}
              <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                {filteredRows.length === 0 && (
                  <p className="text-xs text-zinc-500 py-6 text-center">
                    No analyses for this use case yet. Run a conversation in the Simulator, then analyse it in the Quality Analyzer.
                  </p>
                )}
                {filteredRows.slice(0, 6).map((run) => (
                  <div
                    key={run.id}
                    onClick={() => navigate('/analyzer')}
                    className="p-3 rounded-xl border border-zinc-850 bg-zinc-950/60 hover:border-zinc-750 hover:bg-zinc-900/60 transition-all cursor-pointer flex items-center justify-between gap-3 group"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="shrink-0">
                        {run.passed ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                        ) : (
                          <XCircle className="w-5 h-5 text-rose-500" />
                        )}
                      </div>

                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-zinc-200 group-hover:text-white truncate">
                            {run.profile}
                          </span>
                          <span className={`text-[9px] font-mono px-1.5 py-0.2 rounded border ${badgeFor(run.domainId)}`}>
                            {domainName(run.domainId)}
                          </span>
                          {run.isPlaceholder && <PlaceholderTag />}
                        </div>

                        <div className="flex items-center gap-2">
                          {run.failureType ? (
                            <span className="text-[10px] font-semibold text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20">
                              {run.failureType}
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                              0 Failures Detected
                            </span>
                          )}
                          <span className="text-[10px] text-zinc-500 font-mono">
                            {run.latencyMs != null
                              ? `${run.latencyMs}ms | ${run.tokens ?? 0} tokens`
                              : 'rule-based, no model call'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className={`text-sm font-extrabold font-mono block ${run.passed ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {run.score}%
                      </span>
                      <span className="text-[10px] text-zinc-500 font-mono">
                        {run.timeMs ? relativeTime(run.timeMs) : '-'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              onClick={() => navigate('/analyzer')}
              className="w-full mt-5 py-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 text-xs font-semibold text-zinc-300 hover:text-white transition-colors flex items-center justify-center gap-2"
            >
              <FileCode className="w-3.5 h-3.5 text-indigo-400" />
              Open Quality Analyzer
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
