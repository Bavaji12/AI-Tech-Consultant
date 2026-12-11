import { ArrowRight, BookOpen, CheckCircle2, FileText, Inbox, AlertTriangle, BarChart3 } from 'lucide-react';
import type { EmailRecord, EvalRun, KbEscalation, KbStats, PromptVersion, ScopeProject, ViewId } from '../types.ts';

interface OverviewViewProps {
  kbStats: KbStats | null;
  escalations: KbEscalation[];
  emails: EmailRecord[];
  activePrompt: PromptVersion | null;
  projects: ScopeProject[];
  evalRuns: EvalRun[];
  onNavigate: (view: ViewId) => void;
}

export function OverviewView({
  kbStats,
  escalations,
  emails,
  activePrompt,
  projects,
  evalRuns,
  onNavigate,
}: OverviewViewProps) {
  const pendingEmails = emails.filter((e) => e.status === 'pending_review').length;
  const sensitiveEmails = emails.filter((e) => e.is_sensitive).length;
  const openEsc = escalations.filter((e) => e.status === 'open').length;
  const pendingProposals = projects.reduce(
    (acc, p) => acc + p.analyses.filter((a) => a.approval_status === 'pending_approval').length,
    0
  );
  const streak = activePrompt?.consecutive_unchanged ?? 0;
  const streakPct = Math.min(100, Math.round((streak / 20) * 100));

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-6">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
          Executive Operations Overview
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 max-w-3xl">
          Live status across all three connected AI Tech Consultant applications: Knowledge Brain RAG,
          Customer Inbox Agent, and Five-Agent Meeting-to-Scope Engine.
        </p>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <button
          type="button"
          onClick={() => onNavigate('kb-query')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Knowledge Brain Index</span>
            <BookOpen className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-slate-900 font-mono-tabular">
            {kbStats?.articles_count ?? 0}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono-tabular">
            {kbStats?.chunks_count ?? 0} chunks · {openEsc} open escalations
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inbox')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Customer Inbox Queue</span>
            <Inbox className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-slate-900 font-mono-tabular">
            {emails.length}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono-tabular">
            {pendingEmails} pending review · {sensitiveEmails} sensitive locked
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('scope-transcripts')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Consulting Scope Projects</span>
            <FileText className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-slate-900 font-mono-tabular">
            {projects.length}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono-tabular">
            {pendingProposals} awaiting proposal approval
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('evals')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Recorded Evaluation Runs</span>
            <BarChart3 className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-slate-900 font-mono-tabular">
            {evalRuns.length}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono-tabular">
            60 benchmark cases across 3 services
          </div>
        </button>
      </div>

      {/* 2-Column Operational Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Auto-send Eligibility & Governance */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                20-Consecutive-Unchanged-Draft Eligibility
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Prompt {activePrompt?.version ?? 'v1.0'} · Sensitive categories remain locked under mandatory human review
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inbox-feedback')}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              Manage Prompts <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600">Current Unchanged Approval Streak</span>
              <span className="font-mono-tabular font-semibold text-slate-900">{streak} / 20</span>
            </div>
            <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-700 transition-all duration-300"
                style={{ width: `${streakPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <span>
                Status:{' '}
                <strong className={activePrompt?.auto_send_eligible ? 'text-emerald-700' : 'text-amber-700'}>
                  {activePrompt?.auto_send_eligible ? 'Eligible for Routine Auto-Send' : 'Human Approval Required'}
                </strong>
              </span>
              <span className="font-mono-tabular">
                {activePrompt?.total_approved ?? 0} approved · {activePrompt?.total_edited ?? 0} edited ·{' '}
                {activePrompt?.total_rejected ?? 0} rejected
              </span>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => onNavigate('kb-ingestion')}
              className="text-left p-3.5 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <div className="text-xs font-semibold text-slate-900">1. Crawl Help Docs</div>
              <div className="mt-1 text-xs text-slate-500">Sync sitemap &amp; process screenshots</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('inbox-review')}
              className="text-left p-3.5 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <div className="text-xs font-semibold text-slate-900">2. Review Drafts</div>
              <div className="mt-1 text-xs text-slate-500">Approve, edit, or escalate tickets</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('scope-proposals')}
              className="text-left p-3.5 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <div className="text-xs font-semibold text-slate-900">3. Approve Proposals</div>
              <div className="mt-1 text-xs text-slate-500">Sign off scopes &amp; compare diffs</div>
            </button>
          </div>
        </div>

        {/* Right: Attention Queue */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">Action Queue</h3>
            <span className="text-xs text-slate-500 font-mono-tabular">Live items</span>
          </div>

          <div className="divide-y divide-slate-100">
            <div className="py-3 flex items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-slate-900">Open KB Escalations</div>
                  <div className="text-xs text-slate-500">Low-similarity questions awaiting resolution</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('kb-escalations')}
                className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 font-mono-tabular"
              >
                {openEsc} open
              </button>
            </div>

            <div className="py-3 flex items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <Inbox className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-slate-900">Sensitive Customer Tickets</div>
                  <div className="text-xs text-slate-500">Billing, refund, security &amp; legal locks</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('inbox-review')}
                className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 font-mono-tabular"
              >
                {sensitiveEmails} locked
              </button>
            </div>

            <div className="py-3 flex items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-slate-900">Proposals Pending Sign-off</div>
                  <div className="text-xs text-slate-500">Human gate before client delivery</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('scope-proposals')}
                className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 font-mono-tabular"
              >
                {pendingProposals} pending
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
