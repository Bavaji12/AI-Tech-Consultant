import { useState } from 'react';
import { ExternalLink, Lock, MailPlus, Play, Sparkles, Check, Edit3, XCircle, AlertTriangle } from 'lucide-react';
import { api } from '../api.ts';
import type { EmailRecord, InboxFeedback, PromptVersion } from '../types.ts';

interface InboxAgentViewProps {
  emails: EmailRecord[];
  activePrompt: PromptVersion | null;
  onSelectEmail: (emailId: string) => void;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function InboxAgentView({
  emails,
  activePrompt,
  onSelectEmail,
  onRefresh,
  onError,
}: InboxAgentViewProps) {
  const [filter, setFilter] = useState<'all' | 'pending_review' | 'sensitive' | 'completed'>('all');
  const [search, setSearch] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [showNewForm, setShowNewForm] = useState(false);
  const [newEmail, setNewEmail] = useState({
    sender_name: '',
    sender_email: '',
    subject: '',
    body: '',
  });

  const filtered = emails.filter((em) => {
    if (filter === 'pending_review' && em.status !== 'pending_review') return false;
    if (filter === 'sensitive' && !em.is_sensitive) return false;
    if (filter === 'completed' && !['approved', 'edited', 'auto_sent'].includes(em.status)) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        em.subject.toLowerCase().includes(q) ||
        em.sender_name.toLowerCase().includes(q) ||
        em.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  async function handleGenerateDraft(emailId: string) {
    setProcessingId(emailId);
    try {
      await api.post(`/api/inbox/emails/${emailId}/process`, {});
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to process email');
    } finally {
      setProcessingId(null);
    }
  }

  async function handleBatchGenerate() {
    const targets = filtered.filter((e) => !e.draft_body).slice(0, 5);
    if (targets.length === 0) return;
    setProcessingId('batch');
    try {
      for (const em of targets) {
        await api.post(`/api/inbox/emails/${em.id}/process`, {});
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Batch generation failed');
    } finally {
      setProcessingId(null);
    }
  }

  async function handleCreateEmail(e: React.FormEvent) {
    e.preventDefault();
    setProcessingId('create');
    try {
      const res = await api.post<{ email: EmailRecord }>('/api/inbox/emails', newEmail);
      setNewEmail({ sender_name: '', sender_email: '', subject: '', body: '' });
      setShowNewForm(false);
      await onRefresh();
      onSelectEmail(res.email.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create email');
    } finally {
      setProcessingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Inbox Agent Queue</h2>
          <p className="mt-1 text-sm text-slate-600">
            {emails.length} customer tickets · Active prompt {activePrompt?.version ?? 'v1.0'} · Streak{' '}
            <span className="font-mono-tabular font-semibold">{activePrompt?.consecutive_unchanged ?? 0}/20</span>
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowNewForm((s) => !s)}
            className="px-3.5 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <MailPlus className="w-3.5 h-3.5" />
            New Customer Email
          </button>
          <button
            type="button"
            disabled={processingId === 'batch'}
            onClick={handleBatchGenerate}
            className="px-4 py-2 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" />
            {processingId === 'batch' ? 'Drafting 5...' : 'Draft Next 5 via KB + Claude'}
          </button>
        </div>
      </div>

      {showNewForm && (
        <form onSubmit={handleCreateEmail} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Ingest Customer Email</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              type="text"
              placeholder="Customer Name"
              value={newEmail.sender_name}
              onChange={(e) => setNewEmail((p) => ({ ...p, sender_name: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="email"
              placeholder="customer@domain.com"
              value={newEmail.sender_email}
              onChange={(e) => setNewEmail((p) => ({ ...p, sender_email: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="text"
              placeholder="Subject"
              value={newEmail.subject}
              onChange={(e) => setNewEmail((p) => ({ ...p, subject: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <textarea
            required
            rows={3}
            placeholder="Customer message body..."
            value={newEmail.body}
            onChange={(e) => setNewEmail((p) => ({ ...p, body: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={processingId === 'create'}
            className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
          >
            {processingId === 'create' ? 'Classifying & Drafting...' : 'Classify & Generate Draft'}
          </button>
        </form>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[
            { id: 'all', label: `All (${emails.length})` },
            { id: 'pending_review', label: 'Pending Review' },
            { id: 'sensitive', label: 'Sensitive Locked' },
            { id: 'completed', label: 'Approved / Sent' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as typeof filter)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                filter === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search subject, sender, category..."
          className="w-full sm:w-72 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 font-medium">
                <th className="py-2.5 px-4">Customer &amp; Subject</th>
                <th className="py-2.5 px-4">Classification</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((em) => (
                <tr key={em.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 max-w-md">
                    <div className="font-medium text-slate-900 truncate">{em.subject}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {em.sender_name} · {em.sender_email}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    <div>
                      {em.category} · {em.urgency} urgency · {em.risk_level} risk
                    </div>
                    {em.is_sensitive && (
                      <div className="mt-0.5 text-amber-700 font-medium inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" /> Mandatory human approval
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs font-mono-tabular">
                    <span
                      className={
                        em.status === 'approved' || em.status === 'auto_sent'
                          ? 'text-emerald-700 font-medium'
                          : em.status === 'rejected' || em.status === 'escalated'
                          ? 'text-red-700 font-medium'
                          : 'text-slate-700'
                      }
                    >
                      {em.status}
                    </span>
                    <div className="text-slate-400">
                      {em.draft_body ? `${em.kb_citations.length} KB cites` : 'No draft yet'}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={processingId === em.id}
                        onClick={() => handleGenerateDraft(em.id)}
                        className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100"
                      >
                        {processingId === em.id ? 'Drafting...' : em.draft_body ? 'Re-Draft' : 'Generate Draft'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectEmail(em.id)}
                        className="px-2.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                      >
                        Review
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface EmailReviewViewProps {
  emails: EmailRecord[];
  selectedEmailId: string;
  activePrompt: PromptVersion | null;
  onSelectEmail: (id: string) => void;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function EmailReviewView({
  emails,
  selectedEmailId,
  activePrompt,
  onSelectEmail,
  onRefresh,
  onError,
}: EmailReviewViewProps) {
  const email = emails.find((e) => e.id === selectedEmailId) || emails[0];
  const [editedText, setEditedText] = useState<string>('');
  const [editingId, setEditingId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  if (!email) {
    return <div className="text-sm text-slate-500">No emails loaded.</div>;
  }

  const draftValue = editingId === email.id ? editedText : email.final_body || email.draft_body;

  async function handleGenerate() {
    setBusy(true);
    try {
      const res = await api.post<{ email: EmailRecord }>(`/api/inbox/emails/${email.id}/process`, {});
      setEditingId(email.id);
      setEditedText(res.email.draft_body);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to generate draft');
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(action: 'approve' | 'edit' | 'reject' | 'escalate') {
    setBusy(true);
    try {
      await api.post(`/api/inbox/emails/${email.id}/review`, {
        action,
        edited_body: draftValue,
        notes,
      });
      setNotes('');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Review failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Human Email Review</h2>
          <p className="mt-1 text-xs text-slate-500 font-mono-tabular">
            Active Prompt: {activePrompt?.version ?? 'v1.0'} · Streak: {activePrompt?.consecutive_unchanged ?? 0}/20
            unchanged approvals
          </p>
        </div>
        <select
          aria-label="Select email to review"
          value={email.id}
          onChange={(e) => {
            setEditingId('');
            onSelectEmail(e.target.value);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs max-w-sm"
        >
          {emails.map((e) => (
            <option key={e.id} value={e.id}>
              [{e.status}] {e.id}: {e.subject.slice(0, 48)}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Customer Email + Knowledge Brain Evidence */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="text-xs text-slate-500">
              From {email.sender_name} ({email.sender_email})
            </div>
            <h3 className="text-base font-semibold text-slate-900">{email.subject}</h3>
            <div className="text-xs text-slate-600">
              {email.category} · {email.intent} · {email.urgency} urgency · {email.risk_level} risk
            </div>
            {email.is_sensitive && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center gap-2">
                <Lock className="w-4 h-4 shrink-0" />
                Sensitive category: Auto-send disabled. Requires explicit human approval.
              </div>
            )}
            <div className="pt-2 border-t border-slate-100 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
              {email.body}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h4 className="text-sm font-semibold text-slate-900">
              Knowledge Brain Citations ({email.kb_citations.length})
            </h4>
            {email.kb_citations.length === 0 ? (
              <p className="text-xs text-slate-500">
                {email.draft_body
                  ? 'No KB citations met the threshold; Knowledge Brain escalated this topic.'
                  : 'Click "Generate Draft" to query the Task 1 Knowledge Brain API.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {email.kb_citations.map((c, idx) => (
                  <div key={idx} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-medium text-blue-700 hover:underline inline-flex items-center gap-1"
                    >
                      {c.title}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <div className="text-xs text-slate-500 font-mono-tabular">
                      {c.section} · {(c.similarity * 100).toFixed(0)}% match
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Draft Editor & Human Controls */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">AI Draft Response</h3>
              <div className="text-xs text-slate-500 font-mono-tabular">
                Status: {email.status} · Model: {email.model_used || 'Not generated'}
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleGenerate}
              className="px-3.5 py-2 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 disabled:opacity-60"
            >
              {busy ? 'Working...' : email.draft_body ? 'Regenerate Draft' : 'Generate Draft'}
            </button>
          </div>

          <textarea
            rows={12}
            value={draftValue}
            onChange={(e) => {
              setEditingId(email.id);
              setEditedText(e.target.value);
            }}
            placeholder="Generate a draft to inspect and review..."
            className="w-full rounded-lg border border-slate-300 px-3.5 py-3 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-700"
          />

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional reviewer feedback note (used by prompt optimizer)..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={busy || !draftValue.trim()}
              onClick={() => handleReview('approve')}
              className="px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              Approve {draftValue.trim() === (email.draft_body || '').trim() ? '(Unchanged)' : '(Modified)'}
            </button>
            <button
              type="button"
              disabled={busy || !draftValue.trim()}
              onClick={() => handleReview('edit')}
              className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Save Edit (Resets Streak)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleReview('escalate')}
              className="px-4 py-2 bg-amber-600 text-white text-xs font-medium rounded-lg hover:bg-amber-700 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Escalate
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleReview('reject')}
              className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <XCircle className="w-3.5 h-3.5" />
              Reject
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface FeedbackLearningViewProps {
  prompts: PromptVersion[];
  feedback: InboxFeedback[];
  activePrompt: PromptVersion | null;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function FeedbackLearningView({
  prompts,
  feedback,
  activePrompt,
  onRefresh,
  onError,
}: FeedbackLearningViewProps) {
  const [draftPrompt, setDraftPrompt] = useState(activePrompt?.system_prompt || '');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleOptimize() {
    setBusy(true);
    try {
      const res = await api.post<{ suggested_prompt: string; based_on_edits: number; mode: string }>(
        '/api/inbox/prompts/optimize'
      );
      setDraftPrompt(res.suggested_prompt);
      setNotes(`Optimized via ${res.mode} from ${res.based_on_edits} human edits.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Prompt optimization failed');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/inbox/prompts', { system_prompt: draftPrompt, notes });
      setNotes('');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to publish prompt version');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Feedback &amp; Prompt Learning</h2>
          <p className="mt-1 text-sm text-slate-600">
            Versioned prompts, human feedback logs, and the 20-consecutive-unchanged-draft eligibility engine.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={handleOptimize}
          className="px-4 py-2 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 inline-flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Optimize Prompt from Human Edits
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handlePublish} className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Publish New Prompt Version (Resets Streak to 0)</h3>
          <textarea
            rows={7}
            value={draftPrompt}
            onChange={(e) => setDraftPrompt(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular leading-relaxed"
          />
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Version changelog notes..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
          >
            Activate New Prompt Version
          </button>
        </form>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Prompt Version History</h3>
          <div className="divide-y divide-slate-100">
            {prompts.map((p) => (
              <div key={p.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">
                    {p.version} {p.is_active ? '· Active' : ''}
                  </span>
                  <span className="font-mono-tabular text-slate-600">
                    Streak {p.consecutive_unchanged}/20 · {p.auto_send_eligible ? 'Auto-Send Eligible' : 'Review Required'}
                  </span>
                </div>
                <p className="text-xs text-slate-500">{p.notes || p.system_prompt.slice(0, 120)}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Recent Human Review Feedback ({feedback.length})</h3>
        {feedback.length === 0 ? (
          <p className="text-xs text-slate-500">No human reviews recorded yet. Review a draft in Email Review.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {feedback.map((f) => (
              <div key={f.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-mono-tabular font-semibold text-slate-900">{f.email_id}</span> ·{' '}
                  <span>{f.action}</span> · <span>{f.prompt_version}</span> ·{' '}
                  <span className="text-slate-500">{f.reviewer_notes || (f.unchanged ? 'Unchanged approval' : 'Edited')}</span>
                </div>
                <span className="font-mono-tabular text-slate-400">{f.created_at.slice(0, 19)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
