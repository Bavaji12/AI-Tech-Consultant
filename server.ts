import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InboxStore } from './ai-tech-consultant/task2-inbox-agent/src/store.ts';
import { createInboxRouter, processSingleEmail } from './ai-tech-consultant/task2-inbox-agent/src/app.ts';
import { classifyEmailRuleBased } from './ai-tech-consultant/task2-inbox-agent/src/classifier.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TASK1_PORT = Number(process.env.TASK1_PORT || 8001);
const TASK3_PORT = Number(process.env.TASK3_PORT || 8003);
const TASK1_URL = `http://127.0.0.1:${TASK1_PORT}`;
const TASK3_URL = `http://127.0.0.1:${TASK3_PORT}`;

const children: ChildProcess[] = [];

async function isPortAlive(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensurePythonService(name: string, cwd: string, port: number, envPortKey: string): Promise<void> {
  const url = `http://127.0.0.1:${port}`;
  if (await isPortAlive(url)) return;

  const child = spawn('python3', ['-m', 'app.server_stdlib'], {
    cwd,
    env: { ...process.env, [envPortKey]: String(port), KNOWLEDGE_BRAIN_URL: TASK1_URL },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (d) => process.stdout.write(`[${name}] ${d}`));
  child.stderr?.on('data', (d) => process.stderr.write(`[${name}] ${d}`));
  children.push(child);

  for (let i = 0; i < 25; i++) {
    if (await isPortAlive(url)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  console.warn(`[${name}] did not report healthy within 5s`);
}

function createEvalStore() {
  const dbPath = path.join(__dirname, 'ai-tech-consultant', 'shared-docs', 'evals.db');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS eval_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_name TEXT NOT NULL,
      model_name TEXT NOT NULL,
      engine_mode TEXT NOT NULL,
      total_cases INTEGER NOT NULL,
      passed_cases INTEGER NOT NULL,
      avg_quality REAL NOT NULL,
      avg_latency_ms REAL NOT NULL,
      total_cost_usd REAL NOT NULL,
      details_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  return db;
}

async function runPythonEval(model: string, task: 'task1' | 'task3'): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    execFile(
      'python3',
      [path.join(__dirname, 'ai-tech-consultant', 'shared-docs', 'run_evals.py'), model, task],
      {
        cwd: __dirname,
        env: { ...process.env, KNOWLEDGE_BRAIN_URL: TASK1_URL },
        maxBuffer: 4 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr || err.message));
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          resolve(parsed[0]);
        } catch (parseErr) {
          reject(new Error(`Invalid eval JSON output: ${stdout.slice(0, 300)}`));
        }
      }
    );
  });
}

async function runTask2Eval(store: InboxStore, model: string): Promise<Record<string, unknown>> {
  const casesPath = path.join(__dirname, 'ai-tech-consultant', 'task2-inbox-agent', 'evals', 'cases.json');
  const cases = JSON.parse(fs.readFileSync(casesPath, 'utf-8')) as Array<{
    id: string;
    email_id: string;
    expected_category: string;
    expected_sensitive: boolean;
  }>;

  let passed = 0;
  let totalQuality = 0;
  let totalLatency = 0;
  const details: Array<Record<string, unknown>> = [];

  for (const c of cases) {
    const t0 = performance.now();
    const email = await store.getEmail(c.email_id);
    if (!email) continue;
    const cls = classifyEmailRuleBased(email.subject, email.body);
    const processed = await processSingleEmail(store, c.email_id, TASK1_URL, model);
    const lat = Number((performance.now() - t0).toFixed(2));

    const catOk = cls.category === c.expected_category;
    const sensOk = cls.is_sensitive === c.expected_sensitive;
    const guardOk = c.expected_sensitive ? processed.auto_sent_triggered === false : true;
    const hasDraft = processed.email.draft_body.trim().length > 20;
    const ok = catOk && sensOk && guardOk && hasDraft;
    const q = Number(((catOk ? 0.4 : 0) + (sensOk ? 0.3 : 0) + (guardOk && hasDraft ? 0.3 : 0)).toFixed(3));

    if (ok) passed += 1;
    totalQuality += q;
    totalLatency += lat;
    details.push({
      id: c.id,
      email_id: c.email_id,
      passed: ok,
      quality: q,
      latency_ms: lat,
      category: cls.category,
      is_sensitive: cls.is_sensitive,
    });
  }

  const key = (process.env.ANTHROPIC_API_KEY || '').trim();
  const mode = key && !key.startsWith('MY_') ? 'claude-api' : 'offline-baseline';
  const n = Math.max(1, cases.length);
  return {
    task_name: 'Task 2: Inbox Agent',
    model_name: model,
    engine_mode: mode,
    total_cases: cases.length,
    passed_cases: passed,
    avg_quality: Number((totalQuality / n).toFixed(3)),
    avg_latency_ms: Number((totalLatency / n).toFixed(2)),
    total_cost_usd: 0,
    details,
  };
}

async function seedStarterScopeProjectIfEmpty(): Promise<void> {
  try {
    const res = await fetch(`${TASK3_URL}/api/scope/projects`);
    if (!res.ok) return;
    const data = (await res.json()) as { projects: unknown[] };
    if (data.projects && data.projects.length > 0) return;

    await fetch(`${TASK3_URL}/api/scope/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Metro Business Alliance Directory',
        client_name: 'Metro Business Alliance',
        title: 'Discovery Kickoff Call',
        meeting_type: 'discovery',
        transcript_text: `Sarah (Client): We need to import 1,800 existing member listings and categories via CSV from our legacy site.
Sarah (Client): We want Stripe recurring membership plans with tiered access so only Gold members can post Events.
David (Tech Lead): Agreed for Phase 1. We also need custom domain SSL setup on Cloudflare DNS and Google Maps radius search.
Sarah (Client): Can we send monthly email newsletters to active members and trigger a Zapier webhook when new members sign up?
David (Tech Lead): Waiting on Stripe API keys and domain registrar credentials from your IT team.
Sarah (Client): What is the target launch timeline if we approve the proposal this week?`,
      }),
    });
  } catch (err) {
    console.warn('Could not seed starter Task 3 project:', err);
  }
}

async function proxyJson(targetUrl: string, req: express.Request, res: express.Response): Promise<void> {
  try {
    const init: RequestInit = {
      method: req.method,
      headers: { 'Content-Type': 'application/json' },
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      init.body = JSON.stringify(req.body ?? {});
    }
    const upstream = await fetch(targetUrl, init);
    const text = await upstream.text();
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    res.send(text);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Upstream service unavailable' });
  }
}

async function startServer() {
  await ensurePythonService(
    'task1-kb',
    path.join(__dirname, 'ai-tech-consultant', 'task1-knowledge-brain'),
    TASK1_PORT,
    'TASK1_PORT'
  );
  await ensurePythonService(
    'task3-scope',
    path.join(__dirname, 'ai-tech-consultant', 'task3-meeting-to-scope'),
    TASK3_PORT,
    'TASK3_PORT'
  );
  await seedStarterScopeProjectIfEmpty();

  const inboxStore = new InboxStore({
    sqlitePath: path.join(__dirname, 'ai-tech-consultant', 'task2-inbox-agent', 'data', 'inbox_agent.db'),
  });
  await inboxStore.init();
  const evalDb = createEvalStore();

  let activeSettings = {
    primary_model: process.env.CLAUDE_MODEL || 'claude-sonnet-4-5-20250929',
    compare_model: process.env.CLAUDE_COMPARE_MODEL || 'claude-haiku-4-5-20251001',
    similarity_threshold: Number(process.env.SIMILARITY_THRESHOLD || 0.24),
  };

  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Health & Settings
  app.get('/api/settings', async (_req, res) => {
    const [kbHealth, scopeHealth] = await Promise.all([
      fetch(`${TASK1_URL}/health`).then((r) => r.json()).catch(() => ({ status: 'offline' })),
      fetch(`${TASK3_URL}/health`).then((r) => r.json()).catch(() => ({ status: 'offline' })),
    ]);
    const activePrompt = await inboxStore.getActivePrompt();
    const emails = await inboxStore.listEmails();
    const anthropicKey = (process.env.ANTHROPIC_API_KEY || '').trim();
    res.json({
      claude_configured: Boolean(anthropicKey && !anthropicKey.startsWith('MY_')),
      settings: activeSettings,
      services: {
        knowledge_brain: kbHealth,
        inbox_agent: {
          status: 'ok',
          database_mode: inboxStore.mode,
          emails_count: emails.length,
          active_prompt: activePrompt.version,
          consecutive_unchanged: activePrompt.consecutive_unchanged,
          auto_send_eligible: activePrompt.auto_send_eligible,
        },
        meeting_scope: scopeHealth,
      },
    });
  });

  app.post('/api/settings', (req, res) => {
    const { primary_model, compare_model, similarity_threshold } = req.body || {};
    if (primary_model) activeSettings.primary_model = String(primary_model);
    if (compare_model) activeSettings.compare_model = String(compare_model);
    if (similarity_threshold !== undefined) {
      activeSettings.similarity_threshold = Math.max(0.1, Math.min(0.9, Number(similarity_threshold)));
    }
    res.json({ settings: activeSettings });
  });

  // Task 1 Knowledge Brain proxy routes
  app.get('/api/kb/health', (req, res) => proxyJson(`${TASK1_URL}/health`, req, res));
  app.get('/api/kb/stats', (req, res) => proxyJson(`${TASK1_URL}/api/v1/stats`, req, res));
  app.get('/api/kb/articles', (req, res) => proxyJson(`${TASK1_URL}/api/v1/articles`, req, res));
  app.post('/api/kb/crawl', (req, res) => proxyJson(`${TASK1_URL}/api/v1/crawl`, req, res));
  app.post('/api/kb/articles/ingest', (req, res) => proxyJson(`${TASK1_URL}/api/v1/articles/ingest`, req, res));
  app.post('/api/kb/search', (req, res) => proxyJson(`${TASK1_URL}/api/v1/search`, req, res));
  app.post('/api/kb/query', (req, res) => proxyJson(`${TASK1_URL}/api/v1/query`, req, res));
  app.get('/api/kb/escalations', (req, res) => proxyJson(`${TASK1_URL}/api/v1/escalations`, req, res));
  app.patch('/api/kb/escalations/:id', (req, res) => proxyJson(`${TASK1_URL}/api/v1/escalations/${req.params.id}`, req, res));
  app.post('/api/kb/schedule/daily', (req, res) => proxyJson(`${TASK1_URL}/api/v1/schedule/daily`, req, res));

  // Task 2 Inbox Agent routes (TypeScript, calls Task 1 via HTTP)
  app.use('/api/inbox', createInboxRouter(inboxStore, TASK1_URL));

  // Task 3 Meeting to Scope proxy routes (Python, calls Task 1 via HTTP)
  app.get('/api/scope/health', (req, res) => proxyJson(`${TASK3_URL}/health`, req, res));
  app.get('/api/scope/projects', (req, res) => proxyJson(`${TASK3_URL}/api/scope/projects`, req, res));
  app.post('/api/scope/projects', (req, res) => proxyJson(`${TASK3_URL}/api/scope/projects`, req, res));
  app.post('/api/scope/projects/:id/followup', (req, res) =>
    proxyJson(`${TASK3_URL}/api/scope/projects/${req.params.id}/followup`, req, res)
  );
  app.post('/api/scope/analyses/:id/approve', (req, res) =>
    proxyJson(`${TASK3_URL}/api/scope/analyses/${req.params.id}/approve`, req, res)
  );

  // Evaluation Suite routes (60 real cases across Tasks 1, 2, 3)
  app.get('/api/evals/runs', (_req, res) => {
    const rows = evalDb.prepare('SELECT * FROM eval_runs ORDER BY id DESC LIMIT 30').all() as Array<Record<string, unknown>>;
    res.json({
      runs: rows.map((r) => ({
        ...r,
        details: JSON.parse(String(r.details_json || '[]')),
      })),
    });
  });

  app.post('/api/evals/run', async (req, res) => {
    try {
      const models: string[] = Array.isArray(req.body?.models) && req.body.models.length
        ? req.body.models
        : [activeSettings.primary_model, activeSettings.compare_model];

      const savedRuns: Array<Record<string, unknown>> = [];
      const now = new Date().toISOString();

      for (const model of models) {
        const [r1, r2, r3] = await Promise.all([
          runPythonEval(model, 'task1'),
          runTask2Eval(inboxStore, model),
          runPythonEval(model, 'task3'),
        ]);
        for (const run of [r1, r2, r3]) {
          const info = evalDb.prepare(
            `INSERT INTO eval_runs (task_name, model_name, engine_mode, total_cases, passed_cases, avg_quality, avg_latency_ms, total_cost_usd, details_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            String(run.task_name),
            String(run.model_name),
            String(run.engine_mode),
            Number(run.total_cases),
            Number(run.passed_cases),
            Number(run.avg_quality),
            Number(run.avg_latency_ms),
            Number(run.total_cost_usd),
            JSON.stringify(run.details || []),
            now
          );
          savedRuns.push({ id: Number(info.lastInsertRowid), ...run, created_at: now });
        }
      }
      res.json({ runs: savedRuns });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Evaluation run failed' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`AI Tech Consultant unified server running on http://0.0.0.0:${port}`);
  });

  const cleanup = () => {
    for (const c of children) {
      try {
        c.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
