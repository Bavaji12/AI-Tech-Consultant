import { useState } from 'react';
import { ExternalLink, RefreshCw, Search, ShieldAlert, CheckCircle2, Plus } from 'lucide-react';
import { api } from '../api.ts';
import type { KbArticle, KbEscalation, KbQueryResponse, KbStats } from '../types.ts';

interface KnowledgeBrainViewProps {
  kbStats: KbStats | null;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function KnowledgeBrainView({ kbStats, onRefresh, onError }: KnowledgeBrainViewProps) {
  const [question, setQuestion] = useState('How do I import member categories via CSV file?');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<KbQueryResponse | null>(null);

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (question.trim().length < 2) return;
    setLoading(true);
    try {
      const data = await api.post<KbQueryResponse>('/api/kb/query', {
        question: question.trim(),
        top_k: 5,
        caller: 'dashboard_user',
      });
      setResult(data);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Query failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Knowledge Brain</h2>
          <p className="mt-1 text-sm text-slate-600">
            RAG answers grounded in Brilliant Directories articles, tables, and screenshot vision notes.
          </p>
        </div>
        <div className="text-xs text-slate-500 font-mono-tabular">
          {kbStats?.articles_count ?? 0} articles · {kbStats?.chunks_count ?? 0} indexed chunks ·{' '}
          {kbStats?.database_mode ?? 'loading'}
        </div>
      </div>

      <form onSubmit={handleAsk} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <label htmlFor="kb-question" className="block text-sm font-medium text-slate-900">
          Ask a Brilliant Directories Technical Question
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="kb-question"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g., How do I set up Cloudflare SSL or import members via CSV?"
            className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2"
          >
            <Search className="w-4 h-4" />
            {loading ? 'Querying...' : 'Query Knowledge Brain'}
          </button>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-500">
          <span>Try:</span>
          {[
            'How do I import member categories via CSV file?',
            'How do I set up Stripe recurring billing and webhooks?',
            'What is the nuclear fission pressure limit for a 747 jet engine?',
          ].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setQuestion(sample)}
              className="text-blue-700 hover:underline text-left"
            >
              {sample}
            </button>
          ))}
        </div>
      </form>

      {result && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="text-sm font-semibold text-slate-900">
                {result.escalated ? 'Escalated — Insufficient Evidence' : 'Grounded Answer'}
              </div>
              <div className="text-xs text-slate-500 font-mono-tabular">
                Confidence {(result.confidence * 100).toFixed(1)}% · {result.model_used} · {result.engine_mode}
              </div>
            </div>

            {result.escalated && (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Escalation #{result.escalation_id} Created</div>
                  <div className="mt-0.5">{result.escalation_reason}</div>
                </div>
              </div>
            )}

            <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">{result.answer}</div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Retrieved Evidence &amp; Citations ({result.citations.length})
            </h3>
            {result.citations.length === 0 ? (
              <p className="text-xs text-slate-500">
                No evidence exceeded the similarity threshold. The question was safely escalated rather than guessing.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {result.citations.map((cit, i) => (
                  <div key={`${cit.article_id}-${i}`} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={cit.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-medium text-blue-700 hover:underline inline-flex items-center gap-1"
                      >
                        {cit.title}
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                      <span className="text-xs font-mono-tabular text-slate-600 shrink-0">
                        {(cit.similarity * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Section: {cit.section} · Type: {cit.chunk_type}
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">{cit.excerpt}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface ArticleIngestionViewProps {
  articles: KbArticle[];
  kbStats: KbStats | null;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function ArticleIngestionView({ articles, kbStats, onRefresh, onError }: ArticleIngestionViewProps) {
  const [maxArticles, setMaxArticles] = useState(5);
  const [processScreenshots, setProcessScreenshots] = useState(true);
  const [crawling, setCrawling] = useState(false);
  const [lastRun, setLastRun] = useState<string>('');
  const [customTitle, setCustomTitle] = useState('');
  const [customUrl, setCustomUrl] = useState('https://support.brilliantdirectories.com/support/solutions/articles/custom-guide');
  const [customContent, setCustomContent] = useState('');

  async function handleCrawl() {
    setCrawling(true);
    setLastRun('');
    try {
      const res = await api.post<{ processed_articles: number; skipped_unchanged: number; screenshots_analyzed: number }>(
        '/api/kb/crawl',
        { max_articles: maxArticles, process_screenshots: processScreenshots, trigger_type: 'manual' }
      );
      setLastRun(
        `Crawl complete: ${res.processed_articles} processed, ${res.skipped_unchanged} skipped unchanged, ${res.screenshots_analyzed} screenshots indexed.`
      );
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Crawl failed');
    } finally {
      setCrawling(false);
    }
  }

  async function handleDailySync() {
    setCrawling(true);
    try {
      const res = await api.post<{ processed_articles: number; skipped_unchanged: number }>('/api/kb/schedule/daily');
      setLastRun(
        `Daily incremental sync complete: ${res.processed_articles} updated, ${res.skipped_unchanged} unchanged.`
      );
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Daily sync failed');
    } finally {
      setCrawling(false);
    }
  }

  async function handleCustomIngest(e: React.FormEvent) {
    e.preventDefault();
    if (!customTitle.trim() || !customContent.trim()) return;
    setCrawling(true);
    try {
      await api.post('/api/kb/articles/ingest', {
        title: customTitle.trim(),
        url: customUrl.trim(),
        category: 'Custom Playbook',
        content_text: customContent.trim(),
      });
      setCustomTitle('');
      setCustomContent('');
      setLastRun('Custom article indexed into vector store.');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Ingest failed');
    } finally {
      setCrawling(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Article Ingestion &amp; Crawler</h2>
          <p className="mt-1 text-sm text-slate-600">
            Crawl Brilliant Directories sitemap.xml, extract tables and screenshots, and trigger daily incremental updates.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDailySync}
          disabled={crawling}
          className="px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 inline-flex items-center gap-2"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${crawling ? 'animate-spin' : ''}`} />
          Run Daily Sync Now
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Live Sitemap Crawler</h3>
          <p className="text-xs text-slate-500 font-mono-tabular">
            Source: https://support.brilliantdirectories.com/support/sitemap.xml
          </p>
          <div className="space-y-3">
            <div>
              <label htmlFor="crawl-limit" className="block text-xs font-medium text-slate-700 mb-1">
                Max Articles to Fetch
              </label>
              <input
                id="crawl-limit"
                type="number"
                min={1}
                max={30}
                value={maxArticles}
                onChange={(e) => setMaxArticles(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={processScreenshots}
                onChange={(e) => setProcessScreenshots(e.target.checked)}
                className="rounded border-slate-300"
              />
              Process embedded screenshots with Claude Vision (fallback to alt-text offline)
            </label>
            <button
              type="button"
              onClick={handleCrawl}
              disabled={crawling}
              className="w-full px-4 py-2.5 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 disabled:opacity-60"
            >
              {crawling ? 'Crawling Sitemap...' : 'Crawl Brilliant Directories Sitemap'}
            </button>
            {lastRun && <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">{lastRun}</div>}
          </div>
        </div>

        <form onSubmit={handleCustomIngest} className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
          <h3 className="text-sm font-semibold text-slate-900">Ingest Custom Documentation / Resolution Note</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Article Title"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="Article URL"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <textarea
            rows={4}
            value={customContent}
            onChange={(e) => setCustomContent(e.target.value)}
            placeholder="Paste technical steps, configuration notes, or markdown tables..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={crawling}
            className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Index Custom Article
          </button>
        </form>
      </div>

      {/* Crawl History & Articles Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Indexed Knowledge Base Articles ({articles.length})</h3>
          <span className="text-xs text-slate-500 font-mono-tabular">
            Recent crawl runs: {kbStats?.recent_crawl_runs?.length ?? 0}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 font-medium">
                <th className="py-2.5 px-4">Article Title</th>
                <th className="py-2.5 px-4">Category</th>
                <th className="py-2.5 px-4 text-right">Chunks</th>
                <th className="py-2.5 px-4 text-right">Tables</th>
                <th className="py-2.5 px-4 text-right">Screenshots</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {articles.map((art) => (
                <tr key={art.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4">
                    <a
                      href={art.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-blue-700 hover:underline inline-flex items-center gap-1"
                    >
                      {art.title}
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">{art.category}</td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-700">{art.chunk_count}</td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-700">{art.tables_count}</td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-700">{art.screenshots_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface EscalationsViewProps {
  escalations: KbEscalation[];
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function EscalationsView({ escalations, onRefresh, onError }: EscalationsViewProps) {
  const [notesMap, setNotesMap] = useState<Record<number, string>>({});
  const [savingId, setSavingId] = useState<number | null>(null);

  async function handleResolve(id: number) {
    const notes = (notesMap[id] || '').trim();
    if (notes.length < 2) {
      onError('Enter resolution notes before closing an escalation.');
      return;
    }
    setSavingId(id);
    try {
      await api.patch(`/api/kb/escalations/${id}`, { resolution_notes: notes });
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to resolve escalation');
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Knowledge Brain Escalations</h2>
        <p className="mt-1 text-sm text-slate-600">
          Questions escalated automatically when similarity fell below the grounding threshold.
        </p>
      </div>

      {escalations.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          No Knowledge Brain escalations recorded yet. Ask an out-of-scope question in Knowledge Brain to test escalation routing.
        </div>
      ) : (
        <div className="space-y-4">
          {escalations.map((esc) => (
            <div key={esc.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-slate-900">{esc.question}</div>
                <div className="text-xs font-mono-tabular text-slate-600">
                  #{esc.id} · caller: {esc.caller_service} · similarity: {(esc.top_similarity * 100).toFixed(1)}% ·{' '}
                  <strong className={esc.status === 'open' ? 'text-amber-700' : 'text-emerald-700'}>
                    {esc.status === 'open' ? 'Open' : 'Resolved'}
                  </strong>
                </div>
              </div>
              <p className="text-xs text-slate-600">{esc.reason}</p>

              {esc.status === 'open' ? (
                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <input
                    type="text"
                    value={notesMap[esc.id] || ''}
                    onChange={(e) => setNotesMap((prev) => ({ ...prev, [esc.id]: e.target.value }))}
                    placeholder="Add consultant resolution notes or missing doc URL..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={savingId === esc.id}
                    onClick={() => handleResolve(esc.id)}
                    className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    {savingId === esc.id ? 'Saving...' : 'Mark Resolved'}
                  </button>
                </div>
              ) : (
                <div className="text-xs text-emerald-800 flex items-center gap-1.5 pt-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  Resolution: {esc.resolution_notes}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
