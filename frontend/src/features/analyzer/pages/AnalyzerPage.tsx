import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../../../store/useAppStore';
import { 
  CheckCircle2, 
  XCircle, 
  Clock, 
  AlertTriangle,
  Lightbulb,
  Sparkles,
  Loader2,
  GitCommit,
  ArrowRight,
  ShieldAlert,
  FileText
} from 'lucide-react';
import { API_BASE, apiFetch } from '../../../config';
import { DOMAINS_CONFIG, detectDomainFromPrompt } from '../../../services/mockDb';
import type { AnalysisReport } from '../../../services/mockDb';
import { parseTranscript, normalizeImportedText } from '../parseTranscript';
import { sampleFor } from '../sampleTranscripts';

interface IdentifiedFailure {
  failure_type: string;
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  reason: string;
  suggested_fix: string;
}

interface AnalyzerApiResponse {
  failures: IdentifiedFailure[];
  // Left empty by /analyze: the rewrite is a separate step (/evolve) that the user asks for.
  improvement_summary?: string;
  improved_prompt?: string;
  // Decided by the backend in code: a checklist item failed or a Medium+ failure exists.
  needs_evolution?: boolean;
  checklist_results?: { criteria: string; passed: boolean; evidence: string }[];
  customer_sentiment?: 'positive' | 'neutral' | 'negative';
  // Measured by the server, never invented by the model (null when nothing was measured).
  mode?: 'live' | 'offline' | 'fallback';
  latency_ms?: number | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
}

interface EvolveApiResponse {
  improved_prompt: string;
  improvement_summary: string;
  mode?: 'live' | 'offline' | 'fallback';
  latency_ms?: number | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
}

// The rewrite the user asked for in this session. Nothing is saved until they press Apply.
interface EvolvedResult {
  prompt: string;
  summary: string;
  mode?: 'live' | 'offline' | 'fallback';
  latencyMs: number | null;
  tokens: number | null;
}

// Exactly what was analysed, so generating and applying use it even if the text boxes are edited afterwards.
interface AnalysisInput {
  prompt: string;
  transcript: { role: string; content: string }[];
  checklist?: string[];
  domain: string;
}

const MAX_IMPORT_BYTES = 200_000;
const SEVERITY_PENALTY: Record<string, number> = { Critical: 40, High: 25, Medium: 15, Low: 5 };
const SENTIMENT_SCORE = { positive: 0.6, neutral: 0, negative: -0.5 } as const;
const SENTIMENT_LABEL = { positive: 'Friendly', neutral: 'Neutral', negative: 'Irritated / Frustrated' } as const;
const MODE_NOTE: Record<string, string> = {
  live: 'Analysed by the LLM',
  offline: 'Offline rule-based analysis (no API key): no per-item checklist scoring',
  fallback: 'LLM call failed: rule-based analysis shown',
};

export const AnalyzerPage: React.FC = () => {
  const navigate = useNavigate();
  const { conversations, testCases, versions, setConversationReport, saveEvolvedVersion, fetchVersions } = useAppStore();
  
  const [selectedConversationId, setSelectedConversationId] = useState<string>(
    conversations[0]?.id || ''
  );
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false); // asking the model for an evolved prompt
  const [isEvolving, setIsEvolving] = useState(false);     // saving the applied prompt
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [liveReport, setLiveReport] = useState<AnalyzerApiResponse | null>(null);
  const [evolved, setEvolved] = useState<EvolvedResult | null>(null);
  const [snapshot, setSnapshot] = useState<AnalysisInput | null>(null);
  const [activeTab, setActiveTab] = useState<'runs' | 'custom'>('runs');
  // Sandbox: pick a use case and its latest prompt and checklist load; anything evolved is saved under that use case.
  const [customDomainId, setCustomDomainId] = useState('airline');
  const [customPromptEdited, setCustomPromptEdited] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [customTranscriptText, setCustomTranscriptText] = useState(sampleFor('airline'));
  // True once the user types, imports or clears: from then on a use-case change leaves their transcript alone.
  const [customTranscriptEdited, setCustomTranscriptEdited] = useState(false);

  useEffect(() => {
    fetchVersions();
  }, [fetchVersions]);

  const selectedRun = conversations.find(c => c.id === selectedConversationId) || conversations[0];
  const targetVersion = versions.find(v => v.id === selectedRun?.promptVersionId) || versions[versions.length - 1];
  const storedReport = activeTab === 'runs' ? selectedRun?.analysisReport : undefined;

  /** Newest saved prompt version of a use case (versions are sorted oldest to newest). */
  const baseVersionFor = (domainId: string) => {
    const domain = DOMAINS_CONFIG.find(d => d.id === domainId);
    const inDomain = versions.filter(
      v => v.promptId === domain?.promptId || detectDomainFromPrompt(v.systemPrompt, v.promptId) === domainId
    );
    return inDomain[inDomain.length - 1];
  };
  const customBase = baseVersionFor(customDomainId);
  const domainLabel = (id: string) => DOMAINS_CONFIG.find(d => d.id === id)?.shortName ?? id;
  const parsedTurns = activeTab === 'custom' ? parseTranscript(customTranscriptText) : [];

  // Until the user edits the prompt box, it follows the chosen use case (including versions saved since).
  useEffect(() => {
    if (!customPromptEdited) setCustomPrompt(customBase?.systemPrompt ?? '');
  }, [customBase?.systemPrompt, customPromptEdited]);

  const resetResults = () => {
    setLiveReport(null);
    setEvolved(null);
    setSnapshot(null);
    setAnalysisError(null);
  };

  const handleSelectRun = (id: string) => {
    setSelectedConversationId(id);
    resetResults();
  };

  const handleDomainChange = (domainId: string) => {
    if (customPromptEdited && customPrompt.trim() && !window.confirm('Switching use case replaces the prompt you edited. Continue?')) return;
    setCustomDomainId(domainId);
    setCustomPromptEdited(false);
    if (!customTranscriptEdited) setCustomTranscriptText(sampleFor(domainId));
    resetResults();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // lets the same file be imported again
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setAnalysisError(`That file is too large (limit ${MAX_IMPORT_BYTES / 1000} KB).`);
      return;
    }
    try {
      setCustomTranscriptText(normalizeImportedText(await file.text()));
      setCustomTranscriptEdited(true);
      resetResults();
    } catch {
      setAnalysisError('Could not read that file.');
    }
  };

  /** What the current tab would analyse. */
  const getAnalysisInput = (): AnalysisInput => {
    if (activeTab === 'custom') {
      return {
        prompt: customPrompt,
        transcript: parseTranscript(customTranscriptText),
        checklist: customBase?.checklistConstraints,
        domain: customDomainId,
      };
    }
    return {
      prompt: targetVersion?.systemPrompt || 'You are an AI customer support agent.',
      transcript: (selectedRun?.messages || []).map(m => ({
        role: m.sender === 'agent' ? 'assistant' : 'user',
        content: m.content,
      })),
      checklist: targetVersion?.checklistConstraints,
      domain: detectDomainFromPrompt(targetVersion?.systemPrompt, targetVersion?.promptId),
    };
  };
  const analysedPrompt = () => snapshot?.prompt ?? (activeTab === 'custom' ? customPrompt : targetVersion?.systemPrompt ?? '');

  // Step 1: diagnose. Saves nothing and does not rewrite the prompt.
  const handleRunAnalysis = async () => {
    const input = getAnalysisInput();
    if (input.transcript.length === 0) {
      setAnalysisError('Paste or import a transcript first.');
      return;
    }
    if (!input.prompt.trim()) {
      setAnalysisError('Choose a use case or enter a system prompt first.');
      return;
    }
    setIsAnalyzing(true);
    setAnalysisError(null);
    setEvolved(null);

    try {
      const res = await apiFetch(`${API_BASE}/analyzer/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          original_system_prompt: input.prompt,
          transcript: input.transcript,
          checklist: input.checklist && input.checklist.length > 0 ? input.checklist : undefined
        })
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        throw new Error(errorData?.detail || `Analysis request failed with status ${res.status}`);
      }

      const data: AnalyzerApiResponse = await res.json();
      setLiveReport(data);
      setSnapshot(input);

      // If analyzing a saved conversation run, update its report in store
      if (activeTab === 'runs' && selectedRun) {
        const successScore = Math.max(
          0,
          100 - data.failures.reduce((sum, f) => sum + (SEVERITY_PENALTY[f.severity] ?? 10), 0)
        );
        const sentiment = data.customer_sentiment ?? 'neutral';
        const scored = data.checklist_results ?? [];
        const checklistItems = targetVersion?.checklistConstraints ?? [];
        const updatedReport: AnalysisReport = {
          id: `an_live_${Date.now()}`,
          conversationId: selectedRun.id,
          promptVersionId: selectedRun.promptVersionId,
          successScore: successScore,
          hasFailures: data.failures.length > 0,
          // Real per-item results from the model; when none were scored (offline analysis) say so instead of guessing.
          checklistResults: scored.length > 0
            ? scored.map(r => ({ criteria: r.criteria, passed: r.passed, details: r.evidence, evaluated: true }))
            : checklistItems.map(c => ({
                criteria: c,
                passed: true,
                details: 'Not evaluated (offline analysis cannot score checklist items).',
                evaluated: false
              })),
          sentimentScore: SENTIMENT_SCORE[sentiment],
          sentimentLabel: sentiment,
          analysisMode: data.mode ?? 'live',
          // No rewrite yet: the user asks for one (and may never).
          improvedPrompt: undefined,
          needsEvolution: data.needs_evolution ?? data.failures.length > 0,
          failures: data.failures,
          tokenCount: (data.prompt_tokens ?? 0) + (data.completion_tokens ?? 0),
          latencyMs: data.latency_ms ?? 0,
          costUsd: 0,
          rootCauseExplanation: data.failures.length > 0 
            ? data.failures.map(f => `[${f.severity}] ${f.failure_type}: ${f.reason}`).join(' | ')
            : 'No interaction failures detected. Conversation followed standard guidelines.',
          suggestedPromptImprovement: '',
          createdAt: new Date().toISOString()
        };
        setConversationReport(selectedRun.id, updatedReport);
      }
    } catch (err: any) {
      console.error('Transcript analysis error:', err);
      setAnalysisError(err.message || 'Failed to analyze transcript.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Step 2 (only when the user asks): generate an evolved prompt. Still saves nothing.
  const handleGenerateEvolution = async () => {
    if (isGenerating) return;
    const ctx = snapshot ?? getAnalysisInput();
    const failures = liveReport?.failures ?? storedReport?.failures ?? [];
    const failedChecklist = liveReport?.checklist_results
      ? liveReport.checklist_results.filter(r => !r.passed).map(r => r.criteria)
      : (storedReport?.checklistResults ?? []).filter(r => r.evaluated !== false && !r.passed).map(r => r.criteria);

    setIsGenerating(true);
    setAnalysisError(null);
    try {
      const res = await apiFetch(`${API_BASE}/analyzer/evolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          original_system_prompt: ctx.prompt,
          transcript: ctx.transcript,
          failures,
          failed_checklist: failedChecklist.slice(0, 20),
        })
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        throw new Error(errorData?.detail || `Evolve request failed with status ${res.status}`);
      }
      const data: EvolveApiResponse = await res.json();
      setEvolved({
        prompt: data.improved_prompt,
        summary: data.improvement_summary,
        mode: data.mode,
        latencyMs: data.latency_ms ?? null,
        tokens: data.prompt_tokens != null && data.completion_tokens != null ? data.prompt_tokens + data.completion_tokens : null,
      });
      // Keep the rewrite on the saved run's report so it is still there when the run is reopened.
      if (storedReport && selectedRun) {
        setConversationReport(selectedRun.id, {
          ...storedReport,
          improvedPrompt: data.improved_prompt,
          suggestedPromptImprovement: data.improvement_summary,
        });
      }
    } catch (err: any) {
      console.error('Prompt evolve error:', err);
      setAnalysisError(err.message || 'Failed to generate an evolved prompt.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDiscardEvolution = () => {
    setEvolved(null);
    if (storedReport && selectedRun && storedReport.improvedPrompt) {
      setConversationReport(selectedRun.id, { ...storedReport, improvedPrompt: undefined, suggestedPromptImprovement: '' });
    }
  };

  // Step 3: the only place a version is saved, and it is saved once, under its use case.
  const handleApplyEvolution = async () => {
    const improved = evolved?.prompt ?? storedReport?.improvedPrompt;
    if (!improved || isEvolving) return;
    const ctx = snapshot ?? getAnalysisInput();
    const summary = evolved?.summary || storedReport?.suggestedPromptImprovement || 'Evolved after transcript analysis.';

    setIsEvolving(true);
    try {
      await saveEvolvedVersion(ctx.prompt, improved, summary, ctx.domain);
      navigate('/evolution');
    } catch (err: any) {
      console.error('Failed to evolve prompt:', err);
      setAnalysisError('Could not save evolved prompt version.');
    } finally {
      setIsEvolving(false);
    }
  };

  /** The "want an improved prompt?" area, shared by the live result and a reopened saved report. */
  const renderEvolveSection = (needsEvolution: boolean, savedPrompt?: string, savedSummary?: string) => {
    const prompt = evolved?.prompt ?? savedPrompt;
    const summary = evolved?.summary ?? savedSummary;
    const ctxDomain = (snapshot ?? getAnalysisInput()).domain;

    if (prompt) {
      const unchanged = prompt.trim() === analysedPrompt().trim();
      return (
        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-indigo-500/30 bg-indigo-500/5 space-y-2">
            <h4 className="text-[10px] font-bold text-indigo-300 flex items-center gap-1.5 uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              Evolution Strategy
            </h4>
            <p className="text-xs text-zinc-300 leading-relaxed font-normal">{summary}</p>
          </div>

          {unchanged ? (
            <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>The rewrite left the prompt unchanged, so there is nothing to apply.</span>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                  Evolved System Instructions
                  <span className="font-mono text-amber-400">Not saved yet</span>
                </span>
                <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950 font-mono text-[11px] text-zinc-200 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                  {prompt}
                </div>
                {evolved && (
                  <p className="text-[10px] font-mono text-zinc-500">
                    {evolved.mode === 'live' ? 'Written by the LLM' : 'Rule-based rewrite (no LLM answered)'}
                    {evolved.latencyMs != null ? ` · ${evolved.latencyMs}ms` : ''}
                    {evolved.tokens != null ? ` · ${evolved.tokens} tokens` : ''}
                  </p>
                )}
              </div>

              <button
                onClick={handleApplyEvolution}
                disabled={isEvolving}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-bold text-white flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-indigo-600/20"
              >
                {isEvolving ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitCommit className="w-4 h-4" />}
                {isEvolving ? 'Saving...' : 'Apply Evolution & View Diff'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <p className="text-[10px] text-zinc-500 text-center">Saves one new version under {domainLabel(ctxDomain)}.</p>
            </>
          )}
          <button
            onClick={handleDiscardEvolution}
            className="w-full text-[11px] text-zinc-500 hover:text-zinc-300 underline cursor-pointer"
          >
            Discard this rewrite
          </button>
        </div>
      );
    }

    const generateButton = (label: string, primary: boolean) => (
      <button
        onClick={handleGenerateEvolution}
        disabled={isGenerating}
        className={primary
          ? 'w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-bold text-white flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-indigo-600/20'
          : 'text-[11px] text-zinc-400 hover:text-zinc-200 underline disabled:opacity-50 cursor-pointer'}
      >
        {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : primary ? <Sparkles className="w-4 h-4" /> : null}
        {isGenerating ? 'Writing an improved prompt...' : label}
      </button>
    );

    return needsEvolution ? (
      <div className="p-4 rounded-xl border border-indigo-500/30 bg-indigo-500/5 space-y-3">
        <h4 className="text-[10px] font-bold text-indigo-300 flex items-center gap-1.5 uppercase tracking-wider">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
          Improve the prompt?
        </h4>
        <p className="text-xs text-zinc-300 leading-relaxed">
          The analysis found problems a better prompt could fix. Want me to write an evolved prompt? Nothing is saved until you apply it.
        </p>
        {generateButton('Generate evolved prompt', true)}
      </div>
    ) : (
      <div className="space-y-2">
        <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>No prompt change needed. The current prompt handled this conversation well.</span>
        </div>
        <div className="text-center">{generateButton('Generate an improved prompt anyway', false)}</div>
      </div>
    );
  };

  const severityBadge = (sev: string) => {
    switch (sev.toLowerCase()) {
      case 'critical':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/30';
      case 'high':
        return 'bg-orange-500/20 text-orange-300 border-orange-500/30';
      case 'medium':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/30';
      default:
        return 'bg-blue-500/20 text-blue-300 border-blue-500/30';
    }
  };

  return (
    <div className="flex-1 flex overflow-hidden bg-[#09090b]">
      
      {/* ─── Left: Runs List & Tabs ────────────────────────────── */}
      <div className="w-80 border-r border-[#1f1f23] bg-[#0c0c0e] flex flex-col justify-between shrink-0">
        <div>
          {/* Header & Tabs */}
          <div className="p-4 border-b border-[#1f1f23] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-indigo-400" />
                <h2 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">Quality Assurance</h2>
              </div>
              <span className="text-[10px] font-mono text-zinc-500">FastAPI + LLM</span>
            </div>

            <div className="grid grid-cols-2 p-1 bg-zinc-950 rounded-lg border border-zinc-850">
              <button
                onClick={() => { setActiveTab('runs'); resetResults(); }}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  activeTab === 'runs' ? 'bg-indigo-600 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Saved Runs ({conversations.length})
              </button>
              <button
                onClick={() => { setActiveTab('custom'); resetResults(); }}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  activeTab === 'custom' ? 'bg-indigo-600 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Custom Sandbox
              </button>
            </div>
          </div>

          {/* List of Historical Runs */}
          {activeTab === 'runs' ? (
            <div className="overflow-y-auto p-3 space-y-2 max-h-[calc(100vh-210px)]">
              {conversations.map((run) => {
                const isSuccess = run.status === 'completed';
                const date = new Date(run.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const isSelected = run.id === selectedRun?.id;
                
                return (
                  <div 
                    key={run.id}
                    onClick={() => handleSelectRun(run.id)}
                    className={`p-3 rounded-xl border text-xs cursor-pointer transition-all space-y-2 ${
                      isSelected 
                        ? 'border-indigo-500/60 bg-indigo-600/10 shadow-sm' 
                        : 'border-zinc-850 bg-zinc-950/60 hover:border-zinc-750 hover:bg-zinc-900/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-zinc-200">
                        {testCases.find(tc => tc.id === run.testCaseId)?.name || 'Dialogue Simulation'}
                      </span>
                      <span className="text-[9px] font-mono text-zinc-500">{date}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        {isSuccess ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-rose-400" />
                        )}
                        <span className={`text-[10px] font-semibold ${isSuccess ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {run.analysisReport ? `${run.analysisReport.successScore}% Compliance` : 'Not analyzed'}
                        </span>
                      </div>
                      <span className="text-[9px] font-mono bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 rounded text-zinc-400">
                        v{versions.find(v => v.id === run.promptVersionId)?.versionNumber || '1'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 space-y-3">
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Pick a use case, then paste or import any support transcript to diagnose failure modes. You decide afterwards whether to generate an evolved prompt.
              </p>
              <div className="p-3 bg-zinc-950 border border-zinc-850 rounded-lg text-[10px] text-zinc-400 font-mono space-y-1.5">
                <span className="text-indigo-400 font-bold block uppercase tracking-wider">Format Guidance</span>
                <div>One turn per line, starting with a speaker: Customer, Guest, User, Caller (customer side) or Voice Agent, Agent, AI, Bot, Support (agent side).</div>
                <div>Timestamps are ignored. A line with no speaker continues the previous turn.</div>
                <div>You can also import a .txt or .json file ([{'{'}role, content{'}'}] works).</div>
              </div>
            </div>
          )}
        </div>

        {/* Action button in bottom left */}
        <div className="p-4 border-t border-[#1f1f23] bg-[#09090b]">
          <button
            onClick={() => navigate('/simulator')}
            className="w-full py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-xs font-semibold text-zinc-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-indigo-400" />
            Launch Live Simulation
          </button>
        </div>
      </div>

      {/* ─── Middle: Conversation Transcript Viewer ────────────── */}
      <div className="flex-1 flex flex-col justify-between bg-[#09090b] overflow-hidden">
        {/* Header bar */}
        <div className="h-14 border-b border-[#1f1f23] px-6 flex items-center justify-between shrink-0 bg-[#0c0c0e]">
          <div className="flex items-center gap-3">
            <FileText className="w-4 h-4 text-indigo-400" />
            <h3 className="text-xs font-bold text-zinc-100 uppercase tracking-wider">
              {activeTab === 'custom' ? 'Custom Dialogue Transcript' : 'Conversation Transcript'}
            </h3>
            <span className="text-[10px] font-mono text-zinc-500 bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800">
              {activeTab === 'custom' ? 'Paste or import' : `Run ID: ${selectedRun?.id || 'none'}`}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleRunAnalysis}
              disabled={isAnalyzing}
              className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-2 transition-all cursor-pointer shadow-md shadow-indigo-600/20"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Analyzing with AI...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-indigo-200" />
                  Analyze Transcript
                </>
              )}
            </button>
          </div>
        </div>

        {/* Error notification banner if any */}
        {analysisError && (
          <div className="m-4 p-3 border border-rose-500/30 bg-rose-500/10 rounded-lg text-xs text-rose-300 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{analysisError}</span>
            </div>
            <button onClick={() => setAnalysisError(null)} className="text-[10px] text-rose-400 underline">Dismiss</button>
          </div>
        )}

        {/* Dialogue View / Editor */}
        <div className="flex-1 p-6 overflow-y-auto">
          {activeTab === 'custom' ? (
            <div className="max-w-3xl mx-auto space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-300">Use case</label>
                <select
                  value={customDomainId}
                  onChange={(e) => handleDomainChange(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2.5 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500/60 cursor-pointer"
                >
                  {DOMAINS_CONFIG.map(d => (
                    <option key={d.id} value={d.id}>{d.emoji} {d.name}</option>
                  ))}
                </select>
                <p className="text-[10px] text-zinc-500">
                  {customBase
                    ? `Loaded the latest ${domainLabel(customDomainId)} prompt (v${customBase.versionNumber}) and its ${customBase.checklistConstraints.length}-item checklist. Anything you evolve is saved under ${domainLabel(customDomainId)}.`
                    : 'No saved prompt for this use case yet. Enter one below.'}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                  <GitCommit className="w-3.5 h-3.5 text-indigo-400" />
                  Base System Prompt
                  {customPromptEdited && <span className="font-mono text-[9px] text-amber-400">edited</span>}
                </label>
                <textarea
                  value={customPrompt}
                  onChange={(e) => { setCustomPrompt(e.target.value); setCustomPromptEdited(true); }}
                  rows={6}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-3 text-xs text-zinc-200 font-mono focus:outline-none focus:border-indigo-500/60"
                  placeholder="Enter base system instructions to evaluate..."
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-indigo-400" />
                    Conversation Dialogue Transcript
                  </label>
                  <div className="flex items-center gap-3">
                    <label className="text-[11px] text-indigo-400 hover:text-indigo-300 underline cursor-pointer">
                      Import file
                      <input type="file" accept=".txt,.json,.md,.log,text/plain,application/json" onChange={handleImportFile} className="hidden" />
                    </label>
                    <button
                      onClick={() => { setCustomTranscriptText(sampleFor(customDomainId)); setCustomTranscriptEdited(false); resetResults(); }}
                      className="text-[11px] text-zinc-500 hover:text-zinc-300 underline cursor-pointer"
                    >
                      Load sample
                    </button>
                    <button
                      onClick={() => { setCustomTranscriptText(''); setCustomTranscriptEdited(true); resetResults(); }}
                      className="text-[11px] text-zinc-500 hover:text-zinc-300 underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <textarea
                  value={customTranscriptText}
                  onChange={(e) => { setCustomTranscriptText(e.target.value); setCustomTranscriptEdited(true); }}
                  rows={10}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-3 text-xs text-zinc-200 font-mono leading-relaxed focus:outline-none focus:border-indigo-500/60"
                  placeholder="Customer: ...&#10;Voice Agent: ..."
                />
                <p className="text-[10px] text-zinc-500">
                  {parsedTurns.length === 0
                    ? 'No turns recognised yet.'
                    : `Read as ${parsedTurns.length} turns: ${parsedTurns.filter(t => t.role === 'user').length} customer, ${parsedTurns.filter(t => t.role === 'assistant').length} agent.`}
                </p>
              </div>
            </div>
          ) : selectedRun ? (
            <div className="max-w-2xl mx-auto space-y-4">
              {selectedRun.messages.map((msg) => {
                const isAgent = msg.sender === 'agent';
                const isOverride = msg.sender === 'engineer_override';
                return (
                  <div 
                    key={msg.id}
                    className={`flex ${isAgent ? 'justify-start' : 'justify-end'}`}
                  >
                    <div className={`max-w-md rounded-xl p-4 text-xs leading-relaxed space-y-1.5 shadow-sm ${
                      isAgent 
                        ? 'bg-[#0e0e11] border border-zinc-800 text-zinc-200' 
                        : isOverride
                        ? 'bg-zinc-950 border border-dashed border-indigo-500 text-indigo-300'
                        : 'bg-indigo-600/15 border border-indigo-500/30 text-zinc-100'
                    }`}>
                      <div className="flex items-center justify-between gap-4 border-b border-zinc-800/80 pb-1.5 mb-1.5">
                        <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                          {isAgent ? 'Voice Agent (LLM)' : isOverride ? 'Engineer Override' : 'Customer'}
                        </span>
                        <span className="text-[8px] font-mono text-zinc-500">
                          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="h-full flex items-center justify-center text-zinc-500 text-xs">
              Select a conversation to view dialogue transcript.
            </div>
          )}
        </div>
      </div>

      {/* ─── Right: Evaluation & Prompt Evolution Report Card ──── */}
      <div className="w-[420px] border-l border-[#1f1f23] bg-[#0c0c0e] p-6 overflow-y-auto space-y-6 shrink-0">
        <div className="space-y-1 border-b border-[#1f1f23] pb-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-zinc-100 uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-400" />
              Evaluation & Evolution
            </h2>
            {liveReport && (
              <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-bold">
                ANALYZED
              </span>
            )}
          </div>
          <p className="text-[10px] text-zinc-400">
            LLM diagnostic failure detection and prompt auto-evolution.
          </p>
        </div>

        {/* Live Analysis Results from API */}
        {liveReport ? (
          <div className="space-y-6 animate-in fade-in duration-300">
            {/* Failures Diagnostic Breakdown */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  Identified Interaction Failures ({liveReport.failures.length})
                </h3>
              </div>

              {liveReport.failures.length === 0 ? (
                <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>No dialogue violations detected! Interaction followed all guidelines.</span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {liveReport.failures.map((f, idx) => (
                    <div key={idx} className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/80 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-zinc-200">{f.failure_type}</span>
                        <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full border ${severityBadge(f.severity)}`}>
                          {f.severity.toUpperCase()}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-relaxed">{f.reason}</p>
                      <div className="pt-1.5 border-t border-zinc-850/80 flex items-start gap-1.5 text-[11px] text-indigo-300">
                        <Lightbulb className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                        <span><strong>Fix:</strong> {f.suggested_fix}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Measured facts, sentiment and the per-item checklist from this run */}
            <div className="p-3.5 rounded-xl border border-zinc-800 bg-[#08080a] space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400 font-semibold">
                <span>{MODE_NOTE[liveReport.mode ?? 'live']}</span>
                <span className="font-mono text-zinc-500 shrink-0">
                  {liveReport.latency_ms != null ? `${liveReport.latency_ms}ms` : 'n/a'}
                  {' · '}
                  {liveReport.prompt_tokens != null && liveReport.completion_tokens != null
                    ? `${liveReport.prompt_tokens + liveReport.completion_tokens} tokens`
                    : 'tokens n/a'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-zinc-400 font-semibold">
                <span>Customer Sentiment</span>
                <span className="text-zinc-200">{SENTIMENT_LABEL[liveReport.customer_sentiment ?? 'neutral']}</span>
              </div>
              {liveReport.checklist_results && liveReport.checklist_results.length > 0 ? (
                <div className="space-y-1.5 pt-1.5 border-t border-zinc-850">
                  {liveReport.checklist_results.map((r, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-[11px]">
                      {r.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <span className="text-zinc-300"><strong>{r.criteria}:</strong> <span className="text-zinc-500">{r.evidence}</span></span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[10px] text-zinc-600 pt-1.5 border-t border-zinc-850">No checklist was scored for this analysis.</p>
              )}
            </div>

            {/* Step 2: asked for, not automatic */}
            {renderEvolveSection(liveReport.needs_evolution ?? liveReport.failures.length > 0)}
          </div>
        ) : activeTab === 'runs' && selectedRun?.analysisReport ? (
          /* Stored Analysis Report */
          <div className="space-y-6">
            {/* Measured facts: shown only for real analysis runs; seeded sample reports get "n/a" */}
            <p className="text-[10px] text-zinc-500 leading-relaxed">
              {selectedRun.analysisReport.analysisMode
                ? MODE_NOTE[selectedRun.analysisReport.analysisMode]
                : 'Sample data: this report was not produced by an analysis run. Run the analysis to get real results.'}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 border border-zinc-850 rounded-xl bg-[#08080a] space-y-1">
                <span className="text-[9px] font-mono text-zinc-500 block uppercase tracking-wider">Analysis Latency</span>
                <span className="text-sm font-bold text-zinc-200 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-zinc-500" />
                  {selectedRun.analysisReport.analysisMode === 'live' ? `${selectedRun.analysisReport.latencyMs}ms` : 'n/a'}
                </span>
              </div>
              <div className="p-3 border border-zinc-850 rounded-xl bg-[#08080a] space-y-1">
                <span className="text-[9px] font-mono text-zinc-500 block uppercase tracking-wider">Tokens Used</span>
                <span className="text-sm font-bold text-zinc-200 flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-indigo-400" />
                  {selectedRun.analysisReport.analysisMode === 'live' && selectedRun.analysisReport.tokenCount > 0
                    ? selectedRun.analysisReport.tokenCount
                    : 'n/a'}
                </span>
              </div>
            </div>

            {/* Sentiment Gauge */}
            {(() => {
              const report = selectedRun.analysisReport;
              const sentiment = report.sentimentLabel ?? (report.sentimentScore > 0 ? 'positive' : 'negative');
              const tone = sentiment === 'positive' ? 'emerald' : sentiment === 'neutral' ? 'zinc' : 'rose';
              return (
                <div className="p-4 border border-zinc-850 rounded-xl bg-[#08080a] space-y-2">
                  <div className="flex items-center justify-between text-[10px] text-zinc-400 font-semibold">
                    <span>Customer Sentiment</span>
                    <span className={tone === 'emerald' ? 'text-emerald-400' : tone === 'zinc' ? 'text-zinc-300' : 'text-rose-400'}>
                      {SENTIMENT_LABEL[sentiment]}
                    </span>
                  </div>
                  <div className="w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden">
                    <div
                      className={`h-1.5 rounded-full ${tone === 'emerald' ? 'bg-emerald-500' : tone === 'zinc' ? 'bg-zinc-500' : 'bg-rose-500'}`}
                      style={{ width: `${Math.round(((report.sentimentScore + 1) / 2) * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })()}

            {/* Checklist results */}
            <div className="space-y-2.5">
              <h3 className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">Checklist Compliance</h3>
              <div className="space-y-2">
                {selectedRun.analysisReport.checklistResults.map((result, idx) => (
                  <div key={idx} className="p-2.5 border border-zinc-850 rounded-lg bg-zinc-950/40 text-xs flex items-start gap-2.5">
                    <div className="mt-0.5">
                      {result.evaluated === false ? (
                        <span className="w-4 h-4 inline-flex items-center justify-center text-zinc-600 font-bold">-</span>
                      ) : result.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400" />
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <span className="font-semibold text-zinc-300">{result.criteria}</span>
                      <p className="text-[10px] text-zinc-500 leading-relaxed">{result.details}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Root Cause Details */}
            <div className="p-4 border border-zinc-850 rounded-xl bg-[#08080a] space-y-2">
              <h4 className="text-[10px] font-semibold text-zinc-400 flex items-center gap-1.5 uppercase tracking-wider">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                Root Cause Analysis
              </h4>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                {selectedRun.analysisReport.rootCauseExplanation}
              </p>
            </div>

            {/* Step 2: asked for, not automatic */}
            {renderEvolveSection(
              selectedRun.analysisReport.needsEvolution ?? selectedRun.analysisReport.hasFailures,
              selectedRun.analysisReport.improvedPrompt,
              selectedRun.analysisReport.suggestedPromptImprovement,
            )}
          </div>
        ) : (
          <div className="h-64 border border-zinc-850 rounded-2xl bg-zinc-950/60 flex flex-col items-center justify-center text-center p-6 space-y-3">
            <Sparkles className="w-8 h-8 text-zinc-600" />
            <span className="text-xs text-zinc-400">This conversation has not been analyzed yet.</span>
            <button 
              onClick={handleRunAnalysis}
              disabled={isAnalyzing}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-xs text-white font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-md shadow-indigo-600/20"
            >
              {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {isAnalyzing ? 'Analyzing...' : 'Run QA Evaluation'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
