export interface KbCitation {
  article_id: number;
  title: string;
  url: string;
  section: string;
  chunk_type: string;
  similarity: number;
  excerpt: string;
}

export interface KbQueryResponse {
  question: string;
  answer: string;
  confidence: number;
  escalated: boolean;
  escalation_id: number | null;
  escalation_reason?: string;
  citations: KbCitation[];
  model_used: string;
  engine_mode: string;
  latency_ms: number;
}

export async function queryKnowledgeBrain(
  question: string,
  baseUrl = process.env.KNOWLEDGE_BRAIN_URL || 'http://127.0.0.1:8001',
  model?: string
): Promise<KbQueryResponse> {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/api/v1/query`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question,
      top_k: 5,
      caller: 'inbox_agent',
      model,
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Knowledge Brain HTTP ${resp.status}: ${errText}`);
  }
  return (await resp.json()) as KbQueryResponse;
}
