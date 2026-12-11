import express from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { InboxStore } from './store.ts';
import { queryKnowledgeBrain } from './kbClient.ts';
import { generateClassificationAndDraft } from './claudeDraft.ts';
import { classifyEmailRuleBased } from './classifier.ts';

export function createInboxRouter(store: InboxStore, kbUrl?: string): express.Router {
  const router = express.Router();
  const resolveKbUrl = () => kbUrl || process.env.KNOWLEDGE_BRAIN_URL || 'http://127.0.0.1:8001';

  router.get('/emails', async (_req, res) => {
    try {
      const [emails, activePrompt, prompts] = await Promise.all([
        store.listEmails(),
        store.getActivePrompt(),
        store.listPrompts(),
      ]);
      res.json({ emails, activePrompt, prompts });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load emails' });
    }
  });

  router.post('/emails', async (req, res) => {
    try {
      const { sender_name, sender_email, subject, body, auto_process = true } = req.body || {};
      if (!sender_name || !sender_email || !subject || !body) {
        res.status(400).json({ error: 'sender_name, sender_email, subject, and body are required' });
        return;
      }
      const id = `em-${Date.now()}`;
      const cls = classifyEmailRuleBased(subject, body);
      const activePrompt = await store.getActivePrompt();
      await store.insertEmail({
        id,
        sender_name: String(sender_name),
        sender_email: String(sender_email),
        subject: String(subject),
        body: String(body),
        received_at: new Date().toISOString(),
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
        prompt_version: activePrompt.version,
        status: 'pending_review',
        model_used: '',
        latency_ms: 0,
        reviewed_at: null,
      });

      if (!auto_process) {
        const email = await store.getEmail(id);
        res.status(201).json({ email });
        return;
      }

      const processed = await processSingleEmail(store, id, resolveKbUrl());
      res.status(201).json(processed);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create email' });
    }
  });

  router.post('/emails/:id/process', async (req, res) => {
    try {
      const { model } = req.body || {};
      const result = await processSingleEmail(store, req.params.id, resolveKbUrl(), model);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to process email';
      res.status(msg === 'Email not found' ? 404 : 500).json({ error: msg });
    }
  });

  router.post('/emails/:id/review', async (req, res) => {
    try {
      const { action, edited_body, notes } = req.body || {};
      if (!['approve', 'edit', 'reject', 'escalate'].includes(action)) {
        res.status(400).json({ error: 'action must be approve, edit, reject, or escalate' });
        return;
      }
      const result = await store.recordHumanReview({
        emailId: req.params.id,
        action,
        editedBody: edited_body,
        notes,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to record review';
      res.status(msg === 'Email not found' ? 404 : 500).json({ error: msg });
    }
  });

  router.get('/prompts', async (_req, res) => {
    try {
      const [prompts, feedback, activePrompt] = await Promise.all([
        store.listPrompts(),
        store.listFeedback(50),
        store.getActivePrompt(),
      ]);
      res.json({ prompts, feedback, activePrompt });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch prompts' });
    }
  });

  router.post('/prompts', async (req, res) => {
    try {
      const { system_prompt, notes = '' } = req.body || {};
      if (!system_prompt || String(system_prompt).trim().length < 20) {
        res.status(400).json({ error: 'system_prompt must be at least 20 characters' });
        return;
      }
      const existing = await store.listPrompts();
      const nextNum = existing.length + 1;
      const version = `v1.${nextNum - 1}`;
      const created = await store.createPromptVersion({
        version,
        system_prompt: String(system_prompt).trim(),
        notes: String(notes),
      });
      res.status(201).json({ prompt: created });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create prompt version' });
    }
  });

  router.post('/prompts/optimize', async (_req, res) => {
    try {
      const [activePrompt, feedback] = await Promise.all([
        store.getActivePrompt(),
        store.listFeedback(15),
      ]);
      const edits = feedback.filter((f) => f.action === 'edited' || f.action === 'rejected');
      const apiKey = (process.env.ANTHROPIC_API_KEY || '').trim();

      if (apiKey && !apiKey.startsWith('MY_') && edits.length > 0) {
        const client = new Anthropic({ apiKey });
        const summary = edits
          .slice(0, 6)
          .map(
            (e) =>
              `Action: ${e.action} | Notes: ${e.reviewer_notes}\nOriginal:\n${e.original_draft.slice(0, 300)}\nFinal:\n${e.final_draft.slice(0, 300)}`
          )
          .join('\n---\n');
        const msg = await client.messages.create({
          model: process.env.CLAUDE_MODEL || 'claude-sonnet-4-5-20250929',
          max_tokens: 500,
          system: 'Improve the customer support system prompt based on reviewer edits. Return only the improved system prompt.',
          messages: [{ role: 'user', content: `Current Prompt:\n${activePrompt.system_prompt}\n\nRecent Human Edits:\n${summary}` }],
        });
        const suggested = msg.content
          .filter((b): b is Anthropic.TextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
          .trim();
        res.json({
          suggested_prompt: suggested || activePrompt.system_prompt,
          based_on_edits: edits.length,
          mode: 'claude-api',
        });
        return;
      }

      const learnedRules = edits
        .map((e) => e.reviewer_notes)
        .filter(Boolean)
        .slice(0, 3);
      const addition = learnedRules.length
        ? `\n5. Incorporate reviewer guidance: ${learnedRules.join('; ')}.`
        : '\n5. Lead with direct step-by-step navigation paths (e.g., Settings > General Settings) and verify all cited links.';

      res.json({
        suggested_prompt: `${activePrompt.system_prompt}${addition}`,
        based_on_edits: edits.length,
        mode: 'feedback-rule-synthesis',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to optimize prompt' });
    }
  });

  return router;
}

export async function processSingleEmail(
  store: InboxStore,
  emailId: string,
  kbUrl: string,
  model?: string
): Promise<{
  email: NonNullable<Awaited<ReturnType<InboxStore['getEmail']>>>;
  auto_sent_triggered: boolean;
  activePrompt: Awaited<ReturnType<InboxStore['getActivePrompt']>>;
}> {
  const email = await store.getEmail(emailId);
  if (!email) throw new Error('Email not found');

  const activePrompt = await store.getActivePrompt();
  const kbQuestion = `${email.subject}\n${email.body}`;
  const kbResponse = await queryKnowledgeBrain(kbQuestion, kbUrl, model);

  const generated = await generateClassificationAndDraft({
    sender_name: email.sender_name,
    subject: email.subject,
    body: email.body,
    system_prompt: activePrompt.system_prompt,
    kbResponse,
    model,
  });

  // 20-consecutive-unchanged-draft auto-send eligibility check:
  // Sensitive emails NEVER auto-send even if streak >= 20!
  const canAutoSend =
    activePrompt.auto_send_eligible &&
    !generated.classification.is_sensitive &&
    !kbResponse.escalated &&
    kbResponse.citations.length > 0;

  const updated = (await store.updateEmailDraft(email.id, {
    category: generated.classification.category,
    intent: generated.classification.intent,
    urgency: generated.classification.urgency,
    risk_level: generated.classification.risk_level,
    is_sensitive: generated.classification.is_sensitive,
    kb_citations: kbResponse.citations.map((c) => ({
      title: c.title,
      url: c.url,
      section: c.section,
      similarity: c.similarity,
      excerpt: c.excerpt,
    })),
    kb_escalated: kbResponse.escalated,
    draft_subject: generated.draft_subject,
    draft_body: generated.draft_body,
    final_body: canAutoSend ? generated.draft_body : '',
    prompt_version: activePrompt.version,
    status: canAutoSend ? 'auto_sent' : 'pending_review',
    model_used: `${generated.model_used} (${generated.engine_mode})`,
    latency_ms: generated.latency_ms,
  }))!;

  return {
    email: updated,
    auto_sent_triggered: canAutoSend,
    activePrompt,
  };
}
