# AI Tech Consultant

Full-stack Business Labs capstone platform featuring three connected AI applications (**Knowledge Brain**, **Inbox Agent**, and **Meeting to Scope**) unified behind a 14-screen React + TypeScript + Tailwind dashboard.

See [`ai-tech-consultant/README.md`](./ai-tech-consultant/README.md) for the complete architecture diagram, PostgreSQL + `pgvector` schema, Docker Compose / Render / Vercel deployment setup, automated test results, and 60-case evaluation benchmarks.

## Running Locally

```bash
cp .env.example .env
# Add ANTHROPIC_API_KEY in .env (and DATABASE_URL for PostgreSQL + pgvector)
npm install
npm run dev
```

Open `http://localhost:3000`.
