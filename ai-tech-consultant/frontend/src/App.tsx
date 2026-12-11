import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Calculator,
  CheckSquare,
  Database,
  FileText,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Menu,
  MessageSquareCode,
  RefreshCw,
  Settings,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { api } from './api.ts';
import type {
  EmailRecord,
  EvalRun,
  InboxFeedback,
  KbArticle,
  KbEscalation,
  KbStats,
  PromptVersion,
  ScopeProject,
  SystemSettingsPayload,
  ViewId,
} from './types.ts';
import { OverviewView } from './components/OverviewView.tsx';
import { ArticleIngestionView, EscalationsView, KnowledgeBrainView } from './components/KnowledgeViews.tsx';
import { EmailReviewView, FeedbackLearningView, InboxAgentView } from './components/InboxViews.tsx';
import {
  EstimatesView,
  MeetingTranscriptsView,
  ProposalReviewView,
  RequirementsView,
  ScopeBuilderView,
} from './components/ScopeViews.tsx';
import { EvaluationResultsView, SettingsView } from './components/EvalsAndSettingsViews.tsx';

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: ViewId; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    group: 'Workspace',
    items: [{ id: 'overview', label: 'Overview Dashboard', icon: LayoutDashboard }],
  },
  {
    group: '1. Knowledge Brain',
    items: [
      { id: 'kb-query', label: 'Knowledge Brain', icon: BookOpen },
      { id: 'kb-ingestion', label: 'Article Ingestion', icon: Database },
      { id: 'kb-escalations', label: 'Escalations', icon: AlertTriangle },
    ],
  },
  {
    group: '2. Inbox Agent',
    items: [
      { id: 'inbox', label: 'Inbox Agent', icon: Inbox },
      { id: 'inbox-review', label: 'Email Review', icon: CheckSquare },
      { id: 'inbox-feedback', label: 'Feedback & Learning', icon: Sparkles },
    ],
  },
  {
    group: '3. Meeting to Scope',
    items: [
      { id: 'scope-transcripts', label: 'Meeting Transcripts', icon: MessageSquareCode },
      { id: 'scope-requirements', label: 'Requirements', icon: ListChecks },
      { id: 'scope-builder', label: 'Scope Builder', icon: Wrench },
      { id: 'scope-estimates', label: 'Estimates', icon: Calculator },
      { id: 'scope-proposals', label: 'Proposal Review', icon: FileText },
    ],
  },
  {
    group: 'Governance',
    items: [
      { id: 'evals', label: 'Evaluation Results', icon: BarChart3 },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

export default function App() {
  const [activeView, setActiveView] = useState<ViewId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState('');

  const [kbStats, setKbStats] = useState<KbStats | null>(null);
  const [articles, setArticles] = useState<KbArticle[]>([]);
  const [escalations, setEscalations] = useState<KbEscalation[]>([]);

  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [prompts, setPrompts] = useState<PromptVersion[]>([]);
  const [activePrompt, setActivePrompt] = useState<PromptVersion | null>(null);
  const [feedback, setFeedback] = useState<InboxFeedback[]>([]);
  const [selectedEmailId, setSelectedEmailId] = useState('em-001');

  const [projects, setProjects] = useState<ScopeProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);

  const [evalRuns, setEvalRuns] = useState<EvalRun[]>([]);
  const [systemSettings, setSystemSettings] = useState<SystemSettingsPayload | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [statsRes, artRes, escRes, inboxRes, promptRes, scopeRes, evalRes, settingsRes] =
        await Promise.all([
          api.get<KbStats>('/api/kb/stats'),
          api.get<{ articles: KbArticle[] }>('/api/kb/articles'),
          api.get<{ escalations: KbEscalation[] }>('/api/kb/escalations'),
          api.get<{ emails: EmailRecord[]; activePrompt: PromptVersion; prompts: PromptVersion[] }>('/api/inbox/emails'),
          api.get<{ prompts: PromptVersion[]; feedback: InboxFeedback[] }>('/api/inbox/prompts'),
          api.get<{ projects: ScopeProject[] }>('/api/scope/projects'),
          api.get<{ runs: EvalRun[] }>('/api/evals/runs'),
          api.get<SystemSettingsPayload>('/api/settings'),
        ]);

      setKbStats(statsRes);
      setArticles(artRes.articles || []);
      setEscalations(escRes.escalations || []);
      setEmails(inboxRes.emails || []);
      setActivePrompt(inboxRes.activePrompt || null);
      setPrompts(promptRes.prompts || []);
      setFeedback(promptRes.feedback || []);
      setProjects(scopeRes.projects || []);
      setSelectedProjectId((prev) => prev ?? scopeRes.projects?.[0]?.id ?? null);
      setEvalRuns(evalRes.runs || []);
      setSystemSettings(settingsRes);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to synchronize backend services');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const currentLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeView)?.label || 'Overview Dashboard';

  function navigateTo(view: ViewId) {
    setActiveView(view);
    setMobileNavOpen(false);
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-5 border-b border-slate-200 flex items-center justify-between">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            AI Tech Consultant
          </span>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.group}>
              <div className="px-2.5 mb-1.5 text-xs font-semibold text-slate-400">{group.group}</div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-50 text-blue-800'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-700' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium text-slate-500 truncate">
              AI Tech Consultant / <span className="text-slate-900">{currentLabel}</span>
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Data
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
          {errorBanner && (
            <div className="mb-5 p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-3 text-xs text-red-800">
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner('')}
                className="font-medium underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-5">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
                ))}
              </div>
            </div>
          ) : (
            <>
              {activeView === 'overview' && (
                <OverviewView
                  kbStats={kbStats}
                  escalations={escalations}
                  emails={emails}
                  activePrompt={activePrompt}
                  projects={projects}
                  evalRuns={evalRuns}
                  onNavigate={navigateTo}
                />
              )}
              {activeView === 'kb-query' && (
                <KnowledgeBrainView kbStats={kbStats} onRefresh={refreshAll} onError={setErrorBanner} />
              )}
              {activeView === 'kb-ingestion' && (
                <ArticleIngestionView
                  articles={articles}
                  kbStats={kbStats}
                  onRefresh={refreshAll}
                  onError={setErrorBanner}
                />
              )}
              {activeView === 'kb-escalations' && (
                <EscalationsView escalations={escalations} onRefresh={refreshAll} onError={setErrorBanner} />
              )}
              {activeView === 'inbox' && (
                <InboxAgentView
                  emails={emails}
                  activePrompt={activePrompt}
                  onSelectEmail={(id) => {
                    setSelectedEmailId(id);
                    navigateTo('inbox-review');
                  }}
                  onRefresh={refreshAll}
                  onError={setErrorBanner}
                />
              )}
              {activeView === 'inbox-review' && (
                <EmailReviewView
                  emails={emails}
                  selectedEmailId={selectedEmailId}
                  activePrompt={activePrompt}
                  onSelectEmail={setSelectedEmailId}
                  onRefresh={refreshAll}
                  onError={setErrorBanner}
                />
              )}
              {activeView === 'inbox-feedback' && (
                <FeedbackLearningView
                  prompts={prompts}
                  feedback={feedback}
                  activePrompt={activePrompt}
                  onRefresh={refreshAll}
                  onError={setErrorBanner}
                />
              )}
              {activeView === 'scope-transcripts' && (
                <MeetingTranscriptsView
                  projects={projects}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={setSelectedProjectId}
                  onRefresh={refreshAll}
                  onError={setErrorBanner}
                />
              )}
              {activeView === 'scope-requirements' && (
                <RequirementsView
                  projects={projects}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={setSelectedProjectId}
                  onRefresh={refreshAll}
                  onError={setErrorBanner}
                />
              )}
              {activeView === 'scope-builder' && (
                <ScopeBuilderView
                  projects={projects}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={setSelectedProjectId}
                  onRefresh={refreshAll}
                  onError={setErrorBanner}
                />
              )}
              {activeView === 'scope-estimates' && (
                <EstimatesView
                  projects={projects}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={setSelectedProjectId}
                  onRefresh={refreshAll}
                  onError={setErrorBanner}
                />
              )}
              {activeView === 'scope-proposals' && (
                <ProposalReviewView
                  projects={projects}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={setSelectedProjectId}
                  onRefresh={refreshAll}
                  onError={setErrorBanner}
                />
              )}
              {activeView === 'evals' && (
                <EvaluationResultsView evalRuns={evalRuns} onRefresh={refreshAll} onError={setErrorBanner} />
              )}
              {activeView === 'settings' && (
                <SettingsView systemSettings={systemSettings} onRefresh={refreshAll} onError={setErrorBanner} />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
