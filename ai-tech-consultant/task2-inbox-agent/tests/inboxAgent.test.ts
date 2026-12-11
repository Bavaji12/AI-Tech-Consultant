import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { InboxStore } from '../src/store.ts';
import { SAMPLE_EMAILS } from '../src/seedEmails.ts';
import { classifyEmailRuleBased } from '../src/classifier.ts';
import { processSingleEmail } from '../src/app.ts';

test('at least 50 realistic sample customer emails are seeded', async () => {
  assert.ok(SAMPLE_EMAILS.length >= 50, `Expected >= 50 emails, got ${SAMPLE_EMAILS.length}`);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-test-'));
  const store = new InboxStore({ sqlitePath: path.join(tmpDir, 'inbox.db') });
  await store.init();
  const emails = await store.listEmails();
  assert.ok(emails.length >= 50);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('sensitive emails stay locked under human approval even when 20-streak is reached', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-streak-'));
  const store = new InboxStore({ sqlitePath: path.join(tmpDir, 'inbox.db') });
  await store.init();

  // Mock Task 1 Knowledge Brain HTTP endpoint
  const mockKb = http.createServer((req, res) => {
    if (req.url === '/api/v1/query' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          question: 'test',
          answer: 'Use Members > Member Categories to import CSV files.',
          confidence: 0.85,
          escalated: false,
          escalation_id: null,
          citations: [
            {
              article_id: 1,
              title: 'How To Import Categories Via CSV File',
              url: 'https://support.brilliantdirectories.com/support/solutions/articles/5000558401',
              section: 'Uploading Categories',
              chunk_type: 'text',
              similarity: 0.85,
              excerpt: 'Navigate to Members > Member Categories and upload UTF-8 CSV.',
            },
          ],
          model_used: 'test',
          engine_mode: 'test',
          latency_ms: 5,
        })
      );
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => mockKb.listen(0, '127.0.0.1', resolve));
  const addr = mockKb.address() as { port: number };
  const kbUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Process and approve 19 unchanged non-sensitive drafts -> not yet eligible
    const nonSensitiveIds = SAMPLE_EMAILS.filter(
      (e) => !classifyEmailRuleBased(e.subject, e.body).is_sensitive
    ).map((e) => e.id);

    for (let i = 0; i < 19; i++) {
      await processSingleEmail(store, nonSensitiveIds[i], kbUrl);
      const res = await store.recordHumanReview({ emailId: nonSensitiveIds[i], action: 'approve' });
      assert.equal(res.unchanged, true);
      assert.equal(res.prompt.auto_send_eligible, false);
    }

    // 20th consecutive unchanged approval unlocks auto_send_eligible
    await processSingleEmail(store, nonSensitiveIds[19], kbUrl);
    const twentieth = await store.recordHumanReview({ emailId: nonSensitiveIds[19], action: 'approve' });
    assert.equal(twentieth.prompt.consecutive_unchanged, 20);
    assert.equal(twentieth.prompt.auto_send_eligible, true);

    // Non-sensitive email 21 auto-sends now
    const routineRes = await processSingleEmail(store, nonSensitiveIds[20], kbUrl);
    assert.equal(routineRes.auto_sent_triggered, true);
    assert.equal(routineRes.email.status, 'auto_sent');

    // Sensitive email (refund dispute em-003) MUST remain pending_review!
    const sensitiveRes = await processSingleEmail(store, 'em-003', kbUrl);
    assert.equal(sensitiveRes.email.is_sensitive, true);
    assert.equal(sensitiveRes.auto_sent_triggered, false);
    assert.equal(sensitiveRes.email.status, 'pending_review');

    // Human edit resets the 20-streak counter back to 0!
    const edited = await store.recordHumanReview({
      emailId: nonSensitiveIds[21] || 'em-002',
      action: 'edit',
      editedBody: 'Custom human-edited response.',
      notes: 'Clarified DNS TTL wait time.',
    });
    assert.equal(edited.prompt.consecutive_unchanged, 0);
    assert.equal(edited.prompt.auto_send_eligible, false);
  } finally {
    mockKb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
