import { useState } from 'react';
import { Play, Save, Server } from 'lucide-react';
import { api } from '../api.ts';
import type { EvalRun, SystemSettingsPayload } from '../types.ts';

interface EvaluationResultsViewProps {
  evalRuns: EvalRun[];
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function EvaluationResultsView({ evalRuns, onRefresh, onError }: EvaluationResultsViewProps) {
  const [modelA, setModelA] = useState('claude-sonnet-4-5-20250929');
  const [modelB, setModelB] = useState('claude-haiku-4-5-20251001');
  const [running, setRunning] = useState(false);

  async function handleRunEvals() {
    setRunning(true);
    try {
      await api.post('/api/evals/run', { models: [modelA, modelB] });
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Evaluation run failed');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Evaluation Results (60 Cases)</h2>
          <p className="mt-1 text-sm text-slate-600">
            Executes 20 real evaluation cases per application comparing two models on measured quality, latency, and cost.
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={handleRunEvals}
          className="px-4 py-2.5 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0 inline-flex items-center gap-2"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Running 60 Cases x 2 Models...' : 'Run 60-Case Benchmark'}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="model-a" className="block text-xs font-medium text-slate-700 mb-1">
            Model A (Primary)
          </label>
          <select
            id="model-a"
            value={modelA}
            onChange={(e) => setModelA(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
          >
            <option value="claude-sonnet-4-5-20250929">claude-sonnet-4-5-20250929</option>
            <option value="claude-haiku-4-5-20251001">claude-haiku-4-5-20251001</option>
          </select>
        </div>
        <div>
          <label htmlFor="model-b" className="block text-xs font-medium text-slate-700 mb-1">
            Model B (Comparison)
          </label>
          <select
            id="model-b"
            value={modelB}
            onChange={(e) => setModelB(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
          >
            <option value="claude-haiku-4-5-20251001">claude-haiku-4-5-20251001</option>
            <option value="claude-sonnet-4-5-20250929">claude-sonnet-4-5-20250929</option>
          </select>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Recorded Benchmark Runs ({evalRuns.length})</h3>
          <span className="text-xs text-slate-500">Zero fabricated results — measured at runtime</span>
        </div>
        {evalRuns.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No evaluation runs recorded yet. Click &ldquo;Run 60-Case Benchmark&rdquo; to measure real quality, latency, and cost.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 font-medium">
                  <th className="py-2.5 px-4">Application</th>
                  <th className="py-2.5 px-4">Model</th>
                  <th className="py-2.5 px-4">Engine Mode</th>
                  <th className="py-2.5 px-4 text-right">Passed</th>
                  <th className="py-2.5 px-4 text-right">Avg Quality</th>
                  <th className="py-2.5 px-4 text-right">Avg Latency</th>
                  <th className="py-2.5 px-4 text-right">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {evalRuns.map((run) => (
                  <tr key={run.id}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{run.task_name}</td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-700">{run.model_name}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{run.engine_mode}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">
                      {run.passed_cases}/{run.total_cases}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-blue-700">
                      {(run.avg_quality * 100).toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{run.avg_latency_ms} ms</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">${run.total_cost_usd.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

interface SettingsViewProps {
  systemSettings: SystemSettingsPayload | null;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function SettingsView({ systemSettings, onRefresh, onError }: SettingsViewProps) {
  const [primaryModel, setPrimaryModel] = useState(
    systemSettings?.settings.primary_model || 'claude-sonnet-4-5-20250929'
  );
  const [compareModel, setCompareModel] = useState(
    systemSettings?.settings.compare_model || 'claude-haiku-4-5-20251001'
  );
  const [threshold, setThreshold] = useState(
    systemSettings?.settings.similarity_threshold ?? 0.24
  );
  const [savedMsg, setSavedMsg] = useState('');

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSavedMsg('');
    try {
      await api.post('/api/settings', {
        primary_model: primaryModel,
        compare_model: compareModel,
        similarity_threshold: threshold,
      });
      setSavedMsg('Settings updated.');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save settings');
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Settings &amp; Service Architecture</h2>
        <p className="mt-1 text-sm text-slate-600">
          Server-side API key readiness, inter-service health, and model defaults. API keys never leave the backend.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSave} className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Model &amp; Retrieval Configuration</h3>
          <div>
            <label htmlFor="s-primary" className="block text-xs font-medium text-slate-700 mb-1">
              Primary Claude Model
            </label>
            <select
              id="s-primary"
              value={primaryModel}
              onChange={(e) => setPrimaryModel(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
            >
              <option value="claude-sonnet-4-5-20250929">claude-sonnet-4-5-20250929</option>
              <option value="claude-haiku-4-5-20251001">claude-haiku-4-5-20251001</option>
            </select>
          </div>
          <div>
            <label htmlFor="s-compare" className="block text-xs font-medium text-slate-700 mb-1">
              Secondary Comparison Model
            </label>
            <select
              id="s-compare"
              value={compareModel}
              onChange={(e) => setCompareModel(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
            >
              <option value="claude-haiku-4-5-20251001">claude-haiku-4-5-20251001</option>
              <option value="claude-sonnet-4-5-20250929">claude-sonnet-4-5-20250929</option>
            </select>
          </div>
          <div>
            <label htmlFor="s-thresh" className="block text-xs font-medium text-slate-700 mb-1">
              Knowledge Brain Escalation Similarity Threshold
            </label>
            <input
              id="s-thresh"
              type="number"
              step="0.02"
              min="0.1"
              max="0.9"
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            Save Configuration
          </button>
          {savedMsg && <div className="text-xs text-emerald-700">{savedMsg}</div>}
        </form>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
            <Server className="w-4 h-4 text-slate-500" />
            Connected Microservices &amp; Environment
          </h3>
          <div className="text-xs space-y-2 border-t border-slate-100 pt-3">
            <div className="flex justify-between">
              <span className="text-slate-600">Server ANTHROPIC_API_KEY</span>
              <span className={systemSettings?.claude_configured ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                {systemSettings?.claude_configured ? 'Configured (Server-Side)' : 'Not Set (Grounded Offline Mode)'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Task 1 — Knowledge Brain (Python)</span>
              <span className="font-mono-tabular text-slate-900">
                {String(systemSettings?.services.knowledge_brain?.status || 'unknown')} ·{' '}
                {String(systemSettings?.services.knowledge_brain?.database_mode || '')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Task 2 — Inbox Agent (TypeScript)</span>
              <span className="font-mono-tabular text-slate-900">
                {String(systemSettings?.services.inbox_agent?.status || 'unknown')} ·{' '}
                {String(systemSettings?.services.inbox_agent?.database_mode || '')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Task 3 — Meeting to Scope (Python)</span>
              <span className="font-mono-tabular text-slate-900">
                {String(systemSettings?.services.meeting_scope?.status || 'unknown')} ·{' '}
                {String(systemSettings?.services.meeting_scope?.database_mode || '')}
              </span>
            </div>
          </div>
          <p className="text-xs text-slate-500 border-t border-slate-100 pt-3">
            Set <code className="font-mono-tabular">ANTHROPIC_API_KEY</code> and <code className="font-mono-tabular">DATABASE_URL</code> in
            your deployment Secrets or <code className="font-mono-tabular">.env</code> to switch seamlessly from local SQLite vector storage
            to managed PostgreSQL + pgvector and live Claude API inference.
          </p>
        </div>
      </div>
    </div>
  );
}
