import { useState } from 'react';
import { CheckCircle2, ExternalLink, FileUp, GitCompare, PlusCircle, AlertCircle } from 'lucide-react';
import { api } from '../api.ts';
import type { ScopeAnalysis, ScopeProject } from '../types.ts';

interface ScopeCommonProps {
  projects: ScopeProject[];
  selectedProjectId: number | null;
  onSelectProject: (id: number) => void;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

function getActiveAnalysis(projects: ScopeProject[], selectedProjectId: number | null): {
  project: ScopeProject | null;
  analysis: ScopeAnalysis | null;
} {
  const project = projects.find((p) => p.id === selectedProjectId) || projects[0] || null;
  if (!project || !project.analyses.length) return { project, analysis: null };
  const analysis = project.analyses[project.analyses.length - 1];
  return { project, analysis };
}

function ProjectSelector({
  projects,
  selectedProjectId,
  onSelectProject,
}: {
  projects: ScopeProject[];
  selectedProjectId: number | null;
  onSelectProject: (id: number) => void;
}) {
  if (!projects.length) return null;
  const activeId = selectedProjectId ?? projects[0]?.id;
  return (
    <select
      aria-label="Select consulting project"
      value={activeId}
      onChange={(e) => onSelectProject(Number(e.target.value))}
      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
    >
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name} ({p.client_name})
        </option>
      ))}
    </select>
  );
}

export function MeetingTranscriptsView({
  projects,
  selectedProjectId,
  onSelectProject,
  onRefresh,
  onError,
}: ScopeCommonProps) {
  const [name, setName] = useState('');
  const [clientName, setClientName] = useState('');
  const [title, setTitle] = useState('Discovery Kickoff Call');
  const [transcriptText, setTranscriptText] = useState('');
  const [running, setRunning] = useState(false);

  const { project } = getActiveAnalysis(projects, selectedProjectId);

  async function handleFileRead(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setTranscriptText(text);
    if (!title || title === 'Discovery Kickoff Call') {
      setTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    try {
      const res = await api.post<{ project: ScopeProject }>('/api/scope/projects', {
        name: name.trim(),
        client_name: clientName.trim(),
        title: title.trim(),
        transcript_text: transcriptText.trim(),
        meeting_type: 'discovery',
      });
      setName('');
      setClientName('');
      setTranscriptText('');
      await onRefresh();
      onSelectProject(res.project.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to analyze transcript');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Meeting Transcripts</h2>
          <p className="mt-1 text-sm text-slate-600">
            Upload or paste discovery transcripts to run all 5 agents (Transcript Analyst, Feasibility, Scope, Estimates, Proposal).
          </p>
        </div>
        <ProjectSelector projects={projects} selectedProjectId={selectedProjectId} onSelectProject={onSelectProject} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Analyze New Discovery Transcript</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              type="text"
              placeholder="Project Name (e.g., Legal Network Portal)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="text"
              placeholder="Client Organization"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              placeholder="Meeting Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <label className="px-3 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-medium text-slate-800 cursor-pointer inline-flex items-center gap-1.5">
              <FileUp className="w-3.5 h-3.5" />
              Upload .txt / .md
              <input type="file" accept=".txt,.md,.csv" onChange={handleFileRead} className="sr-only" />
            </label>
          </div>
          <textarea
            required
            rows={8}
            placeholder="Paste meeting transcript lines (e.g., Client: We need CSV member imports and Stripe subscriptions...)"
            value={transcriptText}
            onChange={(e) => setTranscriptText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={running}
            className="w-full px-4 py-2.5 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            <PlusCircle className="w-4 h-4" />
            {running ? 'Running 5-Agent Pipeline...' : 'Run 5-Agent Scope Pipeline'}
          </button>
        </form>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Project Transcript History ({project?.transcripts.length ?? 0})
          </h3>
          {!project || project.transcripts.length === 0 ? (
            <p className="text-xs text-slate-500">No transcripts recorded for this project yet.</p>
          ) : (
            <div className="space-y-4">
              {project.transcripts.map((t) => (
                <div key={t.id} className="border border-slate-200 rounded-lg p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">{t.title}</span>
                    <span className="font-mono-tabular text-slate-500">
                      {t.meeting_type} · {t.created_at.slice(0, 10)}
                    </span>
                  </div>
                  <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
                    {t.transcript_text}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RequirementsView({
  projects,
  selectedProjectId,
  onSelectProject,
}: ScopeCommonProps) {
  const { project, analysis } = getActiveAnalysis(projects, selectedProjectId);

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Requirements &amp; Feasibility</h2>
          <p className="mt-1 text-sm text-slate-600">
            Outputs from Agent 1 (Transcript Analyst) and Agent 2 (Product Feasibility via Task 1 Knowledge Brain).
          </p>
        </div>
        <ProjectSelector projects={projects} selectedProjectId={selectedProjectId} onSelectProject={onSelectProject} />
      </div>

      {!analysis ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
          Select or create a project in Meeting Transcripts first.
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Extracted Requirements &amp; BD Feasibility ({project?.name})
              </h3>
              <span className="text-xs text-slate-500 font-mono-tabular">{analysis.requirements.length} items</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 font-medium">
                    <th className="py-2.5 px-4">ID</th>
                    <th className="py-2.5 px-4">Requirement</th>
                    <th className="py-2.5 px-4">Feasibility</th>
                    <th className="py-2.5 px-4">Knowledge Brain Citations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analysis.requirements.map((req) => {
                    const feas = analysis.feasibility.find((f) => f.req_id === req.id);
                    return (
                      <tr key={req.id} className="align-top hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono-tabular text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {req.id}
                          <div className="text-slate-400 font-normal">{req.priority}</div>
                        </td>
                        <td className="py-3 px-4 max-w-md">
                          <div className="font-medium text-slate-900">{req.title}</div>
                          <div className="text-xs text-slate-600 mt-1">{req.description}</div>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="font-semibold text-slate-900">{feas?.feasibility ?? 'pending'}</div>
                          <div className="text-slate-500 mt-0.5">{feas?.notes}</div>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {feas?.citations.length ? (
                            <div className="space-y-1">
                              {feas.citations.map((c, idx) => (
                                <a
                                  key={idx}
                                  href={c.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-blue-700 hover:underline flex items-center gap-1"
                                >
                                  {c.title}
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              ))}
                            </div>
                          ) : (
                            <span className="text-amber-700">Flagged for verification</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">Decisions</h4>
              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
                {analysis.decisions.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">Dependencies</h4>
              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
                {analysis.dependencies.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <h4 className="text-sm font-semibold text-slate-900">Missing Information</h4>
              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
                {analysis.missing_info.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ScopeBuilderView({
  projects,
  selectedProjectId,
  onSelectProject,
  onRefresh,
  onError,
}: ScopeCommonProps) {
  const { project, analysis } = getActiveAnalysis(projects, selectedProjectId);
  const [followupTitle, setFollowupTitle] = useState('Follow-up Change Review Call');
  const [followupText, setFollowupText] = useState('');
  const [comparing, setComparing] = useState(false);

  async function handleFollowup(e: React.FormEvent) {
    e.preventDefault();
    if (!project) return;
    setComparing(true);
    try {
      await api.post(`/api/scope/projects/${project.id}/followup`, {
        title: followupTitle.trim(),
        transcript_text: followupText.trim(),
      });
      setFollowupText('');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Follow-up comparison failed');
    } finally {
      setComparing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Scope Builder &amp; Follow-up Diff</h2>
          <p className="mt-1 text-sm text-slate-600">
            Structured Scope of Work from Agent 3 plus follow-up meeting comparison against the approved baseline.
          </p>
        </div>
        <ProjectSelector projects={projects} selectedProjectId={selectedProjectId} onSelectProject={onSelectProject} />
      </div>

      {analysis && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Structured Scope of Work</h3>
              <p className="mt-1 text-sm text-slate-700">{analysis.scope.executive_summary}</p>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-slate-900 mb-2">In-Scope Deliverables</h4>
              <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                {analysis.scope.deliverables.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div>
                <h4 className="text-xs font-semibold text-slate-900 mb-1.5">Out of Scope</h4>
                <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600">
                  {analysis.scope.out_of_scope.map((o, i) => (
                    <li key={i}>{o}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="text-xs font-semibold text-slate-900 mb-1.5">Assumptions &amp; Risks</h4>
                <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600">
                  {analysis.scope.assumptions.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          <form onSubmit={handleFollowup} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
            <h3 className="text-sm font-semibold text-slate-900">Compare Follow-up Meeting Transcript</h3>
            <p className="text-xs text-slate-500">
              Compares a follow-up call against the approved baseline scope to detect added, removed, and modified requirements.
            </p>
            <input
              type="text"
              value={followupTitle}
              onChange={(e) => setFollowupTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <textarea
              required
              rows={6}
              value={followupText}
              onChange={(e) => setFollowupText(e.target.value)}
              placeholder="Paste follow-up meeting notes (e.g., Client: Keep CSV import, remove email campaign, and add Salesforce webhook sync...)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={comparing || !project}
              className="w-full px-4 py-2.5 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 inline-flex items-center justify-center gap-1.5"
            >
              <GitCompare className="w-3.5 h-3.5" />
              {comparing ? 'Comparing Scopes...' : 'Generate Change Report'}
            </button>
          </form>
        </div>
      )}

      {project && project.change_reports.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Scope Change Reports ({project.change_reports.length})</h3>
          {project.change_reports.map((rep) => (
            <div key={rep.id} className="border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">{rep.summary}</span>
                <span className="text-xs font-mono-tabular text-slate-600">
                  Effort Delta: {rep.hours_delta.low_delta >= 0 ? `+${rep.hours_delta.low_delta}` : rep.hours_delta.low_delta}h Low /{' '}
                  {rep.hours_delta.likely_delta >= 0 ? `+${rep.hours_delta.likely_delta}` : rep.hours_delta.likely_delta}h Likely
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <div className="font-semibold text-emerald-700 mb-1">Added ({rep.added.length})</div>
                  {rep.added.map((r) => (
                    <div key={r.id} className="text-slate-700">+ {r.title}</div>
                  ))}
                </div>
                <div>
                  <div className="font-semibold text-red-700 mb-1">Removed ({rep.removed.length})</div>
                  {rep.removed.map((r) => (
                    <div key={r.id} className="text-slate-700">- {r.title}</div>
                  ))}
                </div>
                <div>
                  <div className="font-semibold text-amber-700 mb-1">Modified ({rep.modified.length})</div>
                  {rep.modified.map((m, i) => (
                    <div key={i} className="text-slate-700">~ {m.after}</div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function EstimatesView({
  projects,
  selectedProjectId,
  onSelectProject,
}: ScopeCommonProps) {
  const { project, analysis } = getActiveAnalysis(projects, selectedProjectId);

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Developer Effort Estimates</h2>
          <p className="mt-1 text-sm text-slate-600">
            Low, likely, and high engineering hours generated by Agent 4 (Estimation Agent).
          </p>
        </div>
        <ProjectSelector projects={projects} selectedProjectId={selectedProjectId} onSelectProject={onSelectProject} />
      </div>

      {analysis && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Low Estimate</div>
              <div className="mt-1 text-2xl font-semibold font-mono-tabular text-slate-900">
                {analysis.estimates.total_low_hours}h
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Likely Estimate</div>
              <div className="mt-1 text-2xl font-semibold font-mono-tabular text-blue-700">
                {analysis.estimates.total_likely_hours}h
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">High Estimate</div>
              <div className="mt-1 text-2xl font-semibold font-mono-tabular text-slate-900">
                {analysis.estimates.total_high_hours}h
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Budget Range (@ ${analysis.estimates.hourly_rate_usd}/hr)</div>
              <div className="mt-1 text-xl font-semibold font-mono-tabular text-slate-900">
                ${analysis.estimates.estimated_budget_range_usd[0].toLocaleString()}–$
                {analysis.estimates.estimated_budget_range_usd[1].toLocaleString()}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 text-sm font-semibold text-slate-900">
              Workstream Breakdown — {project?.name}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 font-medium">
                    <th className="py-2.5 px-4">ID</th>
                    <th className="py-2.5 px-4">Workstream</th>
                    <th className="py-2.5 px-4">Feasibility</th>
                    <th className="py-2.5 px-4 text-right">Low</th>
                    <th className="py-2.5 px-4 text-right">Likely</th>
                    <th className="py-2.5 px-4 text-right">High</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analysis.estimates.line_items.map((item) => (
                    <tr key={item.req_id}>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold">{item.req_id}</td>
                      <td className="py-2.5 px-4 text-slate-900">{item.title}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">{item.feasibility}</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular">{item.low_hours}h</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-blue-700">
                        {item.likely_hours}h
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular">{item.high_hours}h</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ProposalReviewView({
  projects,
  selectedProjectId,
  onSelectProject,
  onRefresh,
  onError,
}: ScopeCommonProps) {
  const { project, analysis } = getActiveAnalysis(projects, selectedProjectId);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleApproval(status: 'approved' | 'changes_requested') {
    if (!analysis) return;
    setSaving(true);
    try {
      await api.post(`/api/scope/analyses/${analysis.id}/approve`, {
        approval_status: status,
        reviewer_notes: notes,
      });
      setNotes('');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Approval update failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Proposal Review &amp; Approval Gate</h2>
          <p className="mt-1 text-sm text-slate-600">
            Proposals generated by Agent 5 require explicit human approval before client delivery.
          </p>
        </div>
        <ProjectSelector projects={projects} selectedProjectId={selectedProjectId} onSelectProject={onSelectProject} />
      </div>

      {analysis && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
            <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 leading-relaxed">
              {analysis.proposal_markdown}
            </pre>
          </div>

          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">Gate Status</span>
              <span
                className={`font-mono-tabular font-semibold ${
                  analysis.approval_status === 'approved'
                    ? 'text-emerald-700'
                    : analysis.approval_status === 'changes_requested'
                    ? 'text-red-700'
                    : 'text-amber-700'
                }`}
              >
                {analysis.approval_status}
              </span>
            </div>
            <div className="text-xs text-slate-500">
              Project: {project?.name} · Analysis #{analysis.id}
            </div>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Reviewer sign-off notes or requested revisions..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="space-y-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleApproval('approved')}
                className="w-full px-4 py-2.5 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 inline-flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                Approve Proposal for Delivery
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleApproval('changes_requested')}
                className="w-full px-4 py-2.5 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 inline-flex items-center justify-center gap-1.5"
              >
                <AlertCircle className="w-4 h-4" />
                Request Scope Revisions
              </button>
            </div>
            {analysis.reviewer_notes && (
              <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
                Last note: {analysis.reviewer_notes}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
