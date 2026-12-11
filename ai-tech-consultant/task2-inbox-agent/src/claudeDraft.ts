import Anthropic from '@anthropic-ai/sdk';
import { EmailClassification, classifyEmailRuleBased } from './classifier.ts';
import { KbCitation, KbQueryResponse } from './kbClient.ts';

const PRICING: Record<string, { input: number; output: number }> = {
  'claude-sonnet-4-5-20250929': { input: 3.0, output: 15.0 },
  'claude-haiku-4-5-20251001': { input: 0.8, output: 4.0 },
};

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICING[model] || { input: 3.0, output: 15.0 };
  return Number((((inputTokens / 1_000_000) * p.input) + ((outputTokens / 1_000_000) * p.output)).toFixed(6));
}

export interface DraftGenerationResult {
  classification: EmailClassification;
  draft_subject: string;
  draft_body: string;
  model_used: string;
  engine_mode: string;
  latency_ms: number;
  cost_usd: number;
  input_tokens: number;
  output_tokens: number;
}

export async function generateClassificationAndDraft(params: {
  sender_name: string;
  subject: string;
  body: string;
  system_prompt: string;
  kbResponse: KbQueryResponse;
  model?: string;
  apiKey?: string;
}): Promise<DraftGenerationResult> {
  const started = Date.now();
  const baseClass = classifyEmailRuleBased(params.subject, params.body);
  const chosenModel = params.model || process.env.CLAUDE_MODEL || 'claude-sonnet-4-5-20250929';
  const apiKey = (params.apiKey ?? process.env.ANTHROPIC_API_KEY ?? '').trim();

  const citationsText = params.kbResponse.citations
    .map((c: KbCitation, idx: number) => `[${idx + 1}] ${c.title} (${c.url})\n${c.excerpt}`)
    .join('\n\n');

  if (!apiKey || apiKey.startsWith('MY_')) {
    const draftBody = buildGroundedFallbackDraft(
      params.sender_name,
      params.subject,
      baseClass,
      params.kbResponse
    );
    return {
      classification: baseClass,
      draft_subject: `Re: ${params.subject}`,
      draft_body: draftBody,
      model_used: chosenModel,
      engine_mode: 'offline-grounded-template',
      latency_ms: Date.now() - started,
      cost_usd: 0,
      input_tokens: 0,
      output_tokens: 0,
    };
  }

  try {
    const client = new Anthropic({ apiKey });
    const userPrompt = `Customer Name: ${params.sender_name}
Email Subject: ${params.subject}
Email Body:
${params.body}

Rule-based Preliminary Classification: ${JSON.stringify(baseClass)}

Knowledge Brain Retrieved Evidence (escalated=${params.kbResponse.escalated}):
${params.kbResponse.answer}

Citations:
${citationsText || 'None available'}

Respond strictly in JSON with keys:
{
  "category": "...",
  "intent": "...",
  "urgency": "low|medium|high|urgent",
  "risk_level": "low|medium|high|critical",
  "is_sensitive": true|false,
  "draft_subject": "Re: ...",
  "draft_body": "Professional email reply with cited URLs when available"
}`;

    const msg = await client.messages.create({
      model: chosenModel,
      max_tokens: 900,
      system: params.system_prompt,
      messages: [{ role: 'user', content: userPrompt }],
    });

    const text = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n');

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
    const inTok = msg.usage?.input_tokens ?? 0;
    const outTok = msg.usage?.output_tokens ?? 0;

    return {
      classification: {
        category: parsed.category || baseClass.category,
        intent: parsed.intent || baseClass.intent,
        urgency: parsed.urgency || baseClass.urgency,
        risk_level: parsed.risk_level || baseClass.risk_level,
        is_sensitive: Boolean(baseClass.is_sensitive || parsed.is_sensitive),
        sensitivity_reasons: baseClass.sensitivity_reasons,
      },
      draft_subject: parsed.draft_subject || `Re: ${params.subject}`,
      draft_body:
        parsed.draft_body ||
        buildGroundedFallbackDraft(params.sender_name, params.subject, baseClass, params.kbResponse),
      model_used: msg.model || chosenModel,
      engine_mode: 'claude-api',
      latency_ms: Date.now() - started,
      cost_usd: estimateCostUsd(chosenModel, inTok, outTok),
      input_tokens: inTok,
      output_tokens: outTok,
    };
  } catch (err) {
    return {
      classification: baseClass,
      draft_subject: `Re: ${params.subject}`,
      draft_body: buildGroundedFallbackDraft(
        params.sender_name,
        params.subject,
        baseClass,
        params.kbResponse
      ),
      model_used: chosenModel,
      engine_mode: 'claude-fallback-error',
      latency_ms: Date.now() - started,
      cost_usd: 0,
      input_tokens: 0,
      output_tokens: 0,
    };
  }
}

function buildGroundedFallbackDraft(
  senderName: string,
  subject: string,
  cls: EmailClassification,
  kb: KbQueryResponse
): string {
  const firstName = senderName.split(' ')[0] || 'there';

  if (cls.is_sensitive) {
    return `Hi ${firstName},

Thank you for contacting Brilliant Directories Support regarding "${subject}".

Because your request involves ${cls.category.replace(/_/g, ' ')}, I have routed this ticket directly to a senior specialist for manual verification and priority handling. We will follow up with a confirmed resolution shortly.

Best regards,
AI Tech Consultant Support Team`;
  }

  if (kb.escalated || kb.citations.length === 0) {
    return `Hi ${firstName},

Thank you for reaching out about "${subject}".

I checked our official Brilliant Directories documentation and did not find an exact verified guide for this specific configuration. I have escalated your question (Escalation #${kb.escalation_id ?? 'Pending'}) to our senior technical consultant team so we can provide an accurate, tested answer.

Best regards,
AI Tech Consultant Support Team`;
  }

  const references = kb.citations
    .slice(0, 2)
    .map((c) => `- ${c.title}: ${c.url}`)
    .join('\n');

  const topExcerpt = kb.citations[0]?.excerpt || kb.answer;

  return `Hi ${firstName},

Thank you for reaching out regarding "${subject}".

Based on our Brilliant Directories documentation (${kb.citations[0]?.title}), here is the recommended guidance:
${topExcerpt}

Helpful documentation references:
${references}

Please let us know if you would like us to walk through any of these steps together.

Best regards,
AI Tech Consultant Support Team`;
}
