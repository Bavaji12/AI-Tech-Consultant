import 'dotenv/config';
import express from 'express';
import { InboxStore } from './store.ts';
import { createInboxRouter } from './app.ts';

async function main() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const store = new InboxStore();
  await store.init();

  app.get('/health', async (_req, res) => {
    const activePrompt = await store.getActivePrompt();
    const emails = await store.listEmails();
    res.json({
      status: 'ok',
      service: 'task2-inbox-agent',
      database_mode: store.mode,
      emails_count: emails.length,
      active_prompt: activePrompt.version,
      consecutive_unchanged: activePrompt.consecutive_unchanged,
      auto_send_eligible: activePrompt.auto_send_eligible,
    });
  });

  app.use('/api/inbox', createInboxRouter(store));

  const port = Number(process.env.PORT || 8002);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Task 2 Inbox Agent listening on http://0.0.0.0:${port}`);
  });
}

main().catch((err) => {
  console.error('Task 2 startup failed:', err);
  process.exit(1);
});
