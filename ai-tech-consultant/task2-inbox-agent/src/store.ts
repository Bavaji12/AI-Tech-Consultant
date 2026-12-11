import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { SAMPLE_EMAILS } from './seedEmails.ts';
import { classifyEmailRuleBased } from './classifier.ts';

export interface EmailRecord {
  id: string;
  sender_name: string;
  sender_email: string;
  subject: string;
  body: string;
  received_at: string;
  category: string;
  intent: string;
  urgency: string;
  risk_level: string;
  is_sensitive: boolean;
  kb_citations: Array<{ title: string; url: string; section: string; similarity: number; excerpt: string }>;
  kb_escalated: boolean;
  draft_subject: string;
  draft_body: string;
  final_body: string;
  prompt_version: string;
  status: 'pending_review' | 'approved' | 'edited' | 'rejected' | 'escalated' | 'auto_sent';
  model_used: string;
  latency_ms: number;
  reviewed_at: string | null;
}

export interface PromptVersionRecord {
  id: number;
  version: string;
  system_prompt: string;
  notes: string;
  consecutive_unchanged: number;
  auto_send_eligible: boolean;
  total_approved: number;
  total_edited: number;
  total_rejected: number;
  is_active: boolean;
  created_at: string;
}

export interface FeedbackRecord {
  id: number;
  email_id: string;
  action: string;
  prompt_version: string;
  reviewer_notes: string;
  original_draft: string;
  final_draft: string;
  unchanged: boolean;
  created_at: string;
}

const DEFAULT_SYSTEM_PROMPT = `You are a senior Brilliant Directories technical consultant responding to customer support emails.
Always:
1. Ground every technical instruction strictly in the Knowledge Brain citations provided.
2. Include clickable reference URLs from the Knowledge Brain when available.
3. Never invent undocumented features or guarantee billing/legal actions; escalate sensitive cases cleanly.
4. Keep replies clear, polite, concise, and actionable.`;

export class InboxStore {
  private pool: Pool | null = null;
  private sqlite: DatabaseSync | null = null;
  public readonly mode: 'postgresql' | 'sqlite';

  constructor(options?: { databaseUrl?: string; sqlitePath?: string }) {
    const dbUrl = (options?.databaseUrl ?? process.env.DATABASE_URL ?? '').trim();
    if (dbUrl.startsWith('postgres')) {
      this.pool = new Pool({ connectionString: dbUrl });
      this.mode = 'postgresql';
    } else {
      const dbPath =
        options?.sqlitePath ||
        path.resolve(path.dirname(new URL(import.meta.url).pathname), '../data/inbox_agent.db');
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      this.sqlite = new DatabaseSync(dbPath);
      this.mode = 'sqlite';
    }
  }

  async init(): Promise<void> {
    if (this.pool) {
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS prompt_versions (
          id SERIAL PRIMARY KEY,
          version TEXT UNIQUE NOT NULL,
          system_prompt TEXT NOT NULL,
          notes TEXT DEFAULT '',
          consecutive_unchanged INTEGER NOT NULL DEFAULT 0,
          auto_send_eligible BOOLEAN NOT NULL DEFAULT FALSE,
          total_approved INTEGER NOT NULL DEFAULT 0,
          total_edited INTEGER NOT NULL DEFAULT 0,
          total_rejected INTEGER NOT NULL DEFAULT 0,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS inbox_emails (
          id TEXT PRIMARY KEY,
          sender_name TEXT NOT NULL,
          sender_email TEXT NOT NULL,
          subject TEXT NOT NULL,
          body TEXT NOT NULL,
          received_at TEXT NOT NULL,
          category TEXT DEFAULT 'general',
          intent TEXT DEFAULT 'question',
          urgency TEXT DEFAULT 'medium',
          risk_level TEXT DEFAULT 'low',
          is_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
          kb_citations_json JSONB DEFAULT '[]'::jsonb,
          kb_escalated BOOLEAN NOT NULL DEFAULT FALSE,
          draft_subject TEXT DEFAULT '',
          draft_body TEXT DEFAULT '',
          final_body TEXT DEFAULT '',
          prompt_version TEXT DEFAULT 'v1.0',
          status TEXT NOT NULL DEFAULT 'pending_review',
          model_used TEXT DEFAULT '',
          latency_ms INTEGER DEFAULT 0,
          reviewed_at TEXT
        );
        CREATE TABLE IF NOT EXISTS inbox_feedback (
          id SERIAL PRIMARY KEY,
          email_id TEXT NOT NULL REFERENCES inbox_emails(id) ON DELETE CASCADE,
          action TEXT NOT NULL,
          prompt_version TEXT NOT NULL,
          reviewer_notes TEXT DEFAULT '',
          original_draft TEXT NOT NULL,
          final_draft TEXT NOT NULL,
          unchanged BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);
    } else if (this.sqlite) {
      this.sqlite.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS prompt_versions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          version TEXT UNIQUE NOT NULL,
          system_prompt TEXT NOT NULL,
          notes TEXT DEFAULT '',
          consecutive_unchanged INTEGER NOT NULL DEFAULT 0,
          auto_send_eligible INTEGER NOT NULL DEFAULT 0,
          total_approved INTEGER NOT NULL DEFAULT 0,
          total_edited INTEGER NOT NULL DEFAULT 0,
          total_rejected INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS inbox_emails (
          id TEXT PRIMARY KEY,
          sender_name TEXT NOT NULL,
          sender_email TEXT NOT NULL,
          subject TEXT NOT NULL,
          body TEXT NOT NULL,
          received_at TEXT NOT NULL,
          category TEXT DEFAULT 'general',
          intent TEXT DEFAULT 'question',
          urgency TEXT DEFAULT 'medium',
          risk_level TEXT DEFAULT 'low',
          is_sensitive INTEGER NOT NULL DEFAULT 0,
          kb_citations_json TEXT DEFAULT '[]',
          kb_escalated INTEGER NOT NULL DEFAULT 0,
          draft_subject TEXT DEFAULT '',
          draft_body TEXT DEFAULT '',
          final_body TEXT DEFAULT '',
          prompt_version TEXT DEFAULT 'v1.0',
          status TEXT NOT NULL DEFAULT 'pending_review',
          model_used TEXT DEFAULT '',
          latency_ms INTEGER DEFAULT 0,
          reviewed_at TEXT
        );
        CREATE TABLE IF NOT EXISTS inbox_feedback (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email_id TEXT NOT NULL REFERENCES inbox_emails(id) ON DELETE CASCADE,
          action TEXT NOT NULL,
          prompt_version TEXT NOT NULL,
          reviewer_notes TEXT DEFAULT '',
          original_draft TEXT NOT NULL,
          final_draft TEXT NOT NULL,
          unchanged INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
      `);
    }
    await this.seedDefaults();
  }

  private async seedDefaults(): Promise<void> {
    const prompts = await this.listPrompts();
    if (prompts.length === 0) {
      await this.createPromptVersion({
        version: 'v1.0',
        system_prompt: DEFAULT_SYSTEM_PROMPT,
        notes: 'Initial baseline consulting prompt with strict citation grounding.',
      });
    }

    const existing = await this.listEmails();
    if (existing.length === 0) {
      for (const em of SAMPLE_EMAILS) {
        const cls = classifyEmailRuleBased(em.subject, em.body);
        await this.insertEmail({
          id: em.id,
          sender_name: em.sender_name,
          sender_email: em.sender_email,
          subject: em.subject,
          body: em.body,
          received_at: em.received_at,
          category: cls.category,
          intent: cls.intent,
          urgency: cls.urgency,
          risk_level: cls.risk_level,
          is_sensitive: cls.is_sensitive,
          kb_citations: [],
          kb_escalated: false,
          draft_subject: '',
          draft_body: '',
          final_body: '',
          prompt_version: 'v1.0',
          status: 'pending_review',
          model_used: '',
          latency_ms: 0,
          reviewed_at: null,
        });
      }
    }
  }

  async insertEmail(email: EmailRecord): Promise<void> {
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO inbox_emails (id, sender_name, sender_email, subject, body, received_at, category, intent, urgency, risk_level, is_sensitive, kb_citations_json, kb_escalated, draft_subject, draft_body, final_body, prompt_version, status, model_used, latency_ms, reviewed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20,$21)
         ON CONFLICT (id) DO NOTHING`,
        [
          email.id, email.sender_name, email.sender_email, email.subject, email.body, email.received_at,
          email.category, email.intent, email.urgency, email.risk_level, email.is_sensitive,
          JSON.stringify(email.kb_citations), email.kb_escalated, email.draft_subject, email.draft_body,
          email.final_body, email.prompt_version, email.status, email.model_used, email.latency_ms, email.reviewed_at,
        ]
      );
      return;
    }

    this.sqlite!.prepare(
      `INSERT OR IGNORE INTO inbox_emails (id, sender_name, sender_email, subject, body, received_at, category, intent, urgency, risk_level, is_sensitive, kb_citations_json, kb_escalated, draft_subject, draft_body, final_body, prompt_version, status, model_used, latency_ms, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      email.id, email.sender_name, email.sender_email, email.subject, email.body, email.received_at,
      email.category, email.intent, email.urgency, email.risk_level, email.is_sensitive ? 1 : 0,
      JSON.stringify(email.kb_citations), email.kb_escalated ? 1 : 0, email.draft_subject, email.draft_body,
      email.final_body, email.prompt_version, email.status, email.model_used, email.latency_ms, email.reviewed_at
    );
  }

  private mapEmailRow(r: Record<string, unknown>): EmailRecord {
    const citationsRaw = r.kb_citations_json;
    const citations =
      typeof citationsRaw === 'string'
        ? JSON.parse(citationsRaw || '[]')
        : Array.isArray(citationsRaw)
        ? citationsRaw
        : [];
    return {
      id: String(r.id),
      sender_name: String(r.sender_name),
      sender_email: String(r.sender_email),
      subject: String(r.subject),
      body: String(r.body),
      received_at: String(r.received_at),
      category: String(r.category),
      intent: String(r.intent),
      urgency: String(r.urgency),
      risk_level: String(r.risk_level),
      is_sensitive: Boolean(r.is_sensitive),
      kb_citations: citations,
      kb_escalated: Boolean(r.kb_escalated),
      draft_subject: String(r.draft_subject || ''),
      draft_body: String(r.draft_body || ''),
      final_body: String(r.final_body || ''),
      prompt_version: String(r.prompt_version || 'v1.0'),
      status: String(r.status) as EmailRecord['status'],
      model_used: String(r.model_used || ''),
      latency_ms: Number(r.latency_ms || 0),
      reviewed_at: r.reviewed_at ? String(r.reviewed_at) : null,
    };
  }

  async listEmails(): Promise<EmailRecord[]> {
    if (this.pool) {
      const res = await this.pool.query('SELECT * FROM inbox_emails ORDER BY id ASC');
      return res.rows.map((r) => this.mapEmailRow(r));
    }
    const rows = this.sqlite!.prepare('SELECT * FROM inbox_emails ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapEmailRow(r));
  }

  async getEmail(id: string): Promise<EmailRecord | null> {
    if (this.pool) {
      const res = await this.pool.query('SELECT * FROM inbox_emails WHERE id = $1', [id]);
      return res.rows[0] ? this.mapEmailRow(res.rows[0]) : null;
    }
    const row = this.sqlite!.prepare('SELECT * FROM inbox_emails WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapEmailRow(row) : null;
  }

  async updateEmailDraft(
    id: string,
    update: Partial<Pick<EmailRecord, 'category' | 'intent' | 'urgency' | 'risk_level' | 'is_sensitive' | 'kb_citations' | 'kb_escalated' | 'draft_subject' | 'draft_body' | 'final_body' | 'prompt_version' | 'status' | 'model_used' | 'latency_ms' | 'reviewed_at'>>
  ): Promise<EmailRecord | null> {
    const existing = await this.getEmail(id);
    if (!existing) return null;
    const merged: EmailRecord = { ...existing, ...update };
    if (this.pool) {
      await this.pool.query(
        `UPDATE inbox_emails
         SET category=$1, intent=$2, urgency=$3, risk_level=$4, is_sensitive=$5, kb_citations_json=$6::jsonb,
             kb_escalated=$7, draft_subject=$8, draft_body=$9, final_body=$10, prompt_version=$11,
             status=$12, model_used=$13, latency_ms=$14, reviewed_at=$15
         WHERE id=$16`,
        [
          merged.category, merged.intent, merged.urgency, merged.risk_level, merged.is_sensitive,
          JSON.stringify(merged.kb_citations), merged.kb_escalated, merged.draft_subject, merged.draft_body,
          merged.final_body, merged.prompt_version, merged.status, merged.model_used, merged.latency_ms,
          merged.reviewed_at, id,
        ]
      );
    } else {
      this.sqlite!.prepare(
        `UPDATE inbox_emails
         SET category=?, intent=?, urgency=?, risk_level=?, is_sensitive=?, kb_citations_json=?,
             kb_escalated=?, draft_subject=?, draft_body=?, final_body=?, prompt_version=?,
             status=?, model_used=?, latency_ms=?, reviewed_at=?
         WHERE id=?`
      ).run(
        merged.category, merged.intent, merged.urgency, merged.risk_level, merged.is_sensitive ? 1 : 0,
        JSON.stringify(merged.kb_citations), merged.kb_escalated ? 1 : 0, merged.draft_subject, merged.draft_body,
        merged.final_body, merged.prompt_version, merged.status, merged.model_used, merged.latency_ms,
        merged.reviewed_at, id
      );
    }
    return merged;
  }

  async listPrompts(): Promise<PromptVersionRecord[]> {
    if (this.pool) {
      const res = await this.pool.query('SELECT * FROM prompt_versions ORDER BY id DESC');
      return res.rows.map((r) => ({
        ...r,
        auto_send_eligible: Boolean(r.auto_send_eligible),
        is_active: Boolean(r.is_active),
        created_at: r.created_at?.toISOString?.() || String(r.created_at),
      }));
    }
    const rows = this.sqlite!.prepare('SELECT * FROM prompt_versions ORDER BY id DESC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      version: String(r.version),
      system_prompt: String(r.system_prompt),
      notes: String(r.notes || ''),
      consecutive_unchanged: Number(r.consecutive_unchanged),
      auto_send_eligible: Boolean(r.auto_send_eligible),
      total_approved: Number(r.total_approved),
      total_edited: Number(r.total_edited),
      total_rejected: Number(r.total_rejected),
      is_active: Boolean(r.is_active),
      created_at: String(r.created_at),
    }));
  }

  async getActivePrompt(): Promise<PromptVersionRecord> {
    const all = await this.listPrompts();
    return all.find((p) => p.is_active) || all[0];
  }

  async createPromptVersion(input: { version: string; system_prompt: string; notes: string }): Promise<PromptVersionRecord> {
    const now = new Date().toISOString();
    if (this.pool) {
      await this.pool.query('UPDATE prompt_versions SET is_active = FALSE');
      const res = await this.pool.query(
        `INSERT INTO prompt_versions (version, system_prompt, notes, consecutive_unchanged, auto_send_eligible, is_active)
         VALUES ($1, $2, $3, 0, FALSE, TRUE) RETURNING *`,
        [input.version, input.system_prompt, input.notes]
      );
      const r = res.rows[0];
      return { ...r, auto_send_eligible: false, is_active: true, created_at: r.created_at.toISOString() };
    }
    this.sqlite!.prepare('UPDATE prompt_versions SET is_active = 0').run();
    const res = this.sqlite!.prepare(
      `INSERT INTO prompt_versions (version, system_prompt, notes, consecutive_unchanged, auto_send_eligible, total_approved, total_edited, total_rejected, is_active, created_at)
       VALUES (?, ?, ?, 0, 0, 0, 0, 0, 1, ?)`
    ).run(input.version, input.system_prompt, input.notes, now);
    const created = (await this.listPrompts()).find((p) => p.id === Number(res.lastInsertRowid))!;
    return created;
  }

  async recordHumanReview(params: {
    emailId: string;
    action: 'approve' | 'edit' | 'reject' | 'escalate';
    editedBody?: string;
    notes?: string;
  }): Promise<{ email: EmailRecord; prompt: PromptVersionRecord; unchanged: boolean }> {
    const email = await this.getEmail(params.emailId);
    if (!email) throw new Error('Email not found');
    const prompt = await this.getActivePrompt();
    const now = new Date().toISOString();

    const originalDraft = email.draft_body || '';
    const finalDraft = (params.editedBody ?? originalDraft).trim();
    const unchanged =
      params.action === 'approve' &&
      originalDraft.trim().length > 0 &&
      finalDraft === originalDraft.trim();

    let nextStatus: EmailRecord['status'] = 'approved';
    if (params.action === 'edit') nextStatus = 'edited';
    if (params.action === 'reject') nextStatus = 'rejected';
    if (params.action === 'escalate') nextStatus = 'escalated';

    const updatedEmail = (await this.updateEmailDraft(email.id, {
      final_body: finalDraft,
      status: nextStatus,
      reviewed_at: now,
    }))!;

    // 20-consecutive-unchanged-draft rule:
    // Approving an unchanged non-sensitive draft increments streak; editing/rejecting/escalating resets streak to 0.
    let nextStreak = prompt.consecutive_unchanged;
    let totalApproved = prompt.total_approved;
    let totalEdited = prompt.total_edited;
    let totalRejected = prompt.total_rejected;

    if (params.action === 'approve' && unchanged) {
      nextStreak += 1;
      totalApproved += 1;
    } else if (params.action === 'approve' && !unchanged) {
      nextStreak = 0;
      totalEdited += 1;
    } else if (params.action === 'edit') {
      nextStreak = 0;
      totalEdited += 1;
    } else if (params.action === 'reject') {
      nextStreak = 0;
      totalRejected += 1;
    } else if (params.action === 'escalate') {
      nextStreak = 0;
    }

    const autoEligible = nextStreak >= 20;

    if (this.pool) {
      await this.pool.query(
        `UPDATE prompt_versions
         SET consecutive_unchanged=$1, auto_send_eligible=$2, total_approved=$3, total_edited=$4, total_rejected=$5
         WHERE id=$6`,
        [nextStreak, autoEligible, totalApproved, totalEdited, totalRejected, prompt.id]
      );
      await this.pool.query(
        `INSERT INTO inbox_feedback (email_id, action, prompt_version, reviewer_notes, original_draft, final_draft, unchanged)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [email.id, nextStatus, prompt.version, params.notes || '', originalDraft, finalDraft, unchanged]
      );
    } else {
      this.sqlite!.prepare(
        `UPDATE prompt_versions
         SET consecutive_unchanged=?, auto_send_eligible=?, total_approved=?, total_edited=?, total_rejected=?
         WHERE id=?`
      ).run(nextStreak, autoEligible ? 1 : 0, totalApproved, totalEdited, totalRejected, prompt.id);
      this.sqlite!.prepare(
        `INSERT INTO inbox_feedback (email_id, action, prompt_version, reviewer_notes, original_draft, final_draft, unchanged, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(email.id, nextStatus, prompt.version, params.notes || '', originalDraft, finalDraft, unchanged ? 1 : 0, now);
    }

    const updatedPrompt = await this.getActivePrompt();
    return { email: updatedEmail, prompt: updatedPrompt, unchanged };
  }

  async listFeedback(limit = 50): Promise<FeedbackRecord[]> {
    if (this.pool) {
      const res = await this.pool.query('SELECT * FROM inbox_feedback ORDER BY id DESC LIMIT $1', [limit]);
      return res.rows.map((r) => ({ ...r, unchanged: Boolean(r.unchanged), created_at: r.created_at.toISOString() }));
    }
    const rows = this.sqlite!.prepare('SELECT * FROM inbox_feedback ORDER BY id DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      email_id: String(r.email_id),
      action: String(r.action),
      prompt_version: String(r.prompt_version),
      reviewer_notes: String(r.reviewer_notes || ''),
      original_draft: String(r.original_draft),
      final_draft: String(r.final_draft),
      unchanged: Boolean(r.unchanged),
      created_at: String(r.created_at),
    }));
  }
}
