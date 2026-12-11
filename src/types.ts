export type ViewId =
  | 'overview'
  | 'kb-query'
  | 'kb-ingestion'
  | 'kb-escalations'
  | 'inbox'
  | 'inbox-review'
  | 'inbox-feedback'
  | 'scope-transcripts'
  | 'scope-requirements'
  | 'scope-builder'
  | 'scope-estimates'
  | 'scope-proposals'
  | 'evals'
  | 'settings';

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
  cost_usd?: number;
}

export interface KbArticle {
  id: number;
  url: string;
  title: string;
  category: string;
  tables_count: number;
  screenshots_count: number;
  screenshots: Array<{ url: string; alt: string; section: string; vision_summary?: string }>;
  updated_at: string;
  chunk_count: number;
}

export interface KbEscalation {
  id: number;
  question: string;
  caller_service: string;
  reason: string;
  top_similarity: number;
  status: 'open' | 'resolved';
  resolution_notes: string;
  created_at: string;
  resolved_at: string | null;
}

export interface KbCrawlRun {
  id: number;
  trigger_type: string;
  discovered_urls: number;
  processed_articles: number;
  skipped_unchanged: number;
  failed_articles: number;
  screenshots_analyzed: number;
  status: string;
  finished_at: string;
}

export interface KbStats {
  status: string;
  database_mode: string;
  claude_configured: boolean;
  articles_count: number;
  chunks_count: number;
  open_escalations: number;
  recent_crawl_runs: KbCrawlRun[];
}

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
  kb_citations: KbCitation[];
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

export interface PromptVersion {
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

export interface InboxFeedback {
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

export interface ScopeRequirement {
  id: string;
  title: string;
  description: string;
  priority: string;
  source_quote: string;
}

export interface FeasibilityFinding {
  req_id: string;
  title: string;
  feasibility: string;
  confidence: number;
  escalated: boolean;
  notes: string;
  citations: Array<{ title: string; url: string; similarity: number }>;
}

export interface ScopeAnalysis {
  id: number;
  project_id: number;
  transcript_id: number;
  requirements: ScopeRequirement[];
  decisions: string[];
  dependencies: string[];
  missing_info: string[];
  feasibility: FeasibilityFinding[];
  scope: {
    project_name: string;
    executive_summary: string;
    in_scope: Array<{ req_id: string; title: string; feasibility: string; priority: string }>;
    out_of_scope: string[];
    deliverables: string[];
    assumptions: string[];
    risks: string[];
  };
  estimates: {
    line_items: Array<{
      req_id: string;
      title: string;
      feasibility: string;
      low_hours: number;
      likely_hours: number;
      high_hours: number;
    }>;
    total_low_hours: number;
    total_likely_hours: number;
    total_high_hours: number;
    hourly_rate_usd: number;
    estimated_budget_range_usd: [number, number];
  };
  proposal_markdown: string;
  approval_status: 'pending_approval' | 'approved' | 'changes_requested';
  reviewer_notes: string;
  model_used: string;
  created_at: string;
  approved_at: string | null;
}

export interface ScopeChangeReport {
  id: number;
  project_id: number;
  baseline_analysis_id: number;
  followup_analysis_id: number;
  added: ScopeRequirement[];
  removed: ScopeRequirement[];
  modified: Array<{
    baseline_req_id: string;
    followup_req_id: string;
    before: string;
    after: string;
    similarity: number;
  }>;
  hours_delta: {
    low_delta: number;
    likely_delta: number;
    high_delta: number;
  };
  summary: string;
  created_at: string;
}

export interface ScopeProject {
  id: number;
  name: string;
  client_name: string;
  approved_analysis_id: number | null;
  created_at: string;
  transcripts: Array<{
    id: number;
    project_id: number;
    meeting_type: string;
    title: string;
    transcript_text: string;
    created_at: string;
  }>;
  analyses: ScopeAnalysis[];
  change_reports: ScopeChangeReport[];
}

export interface EvalRun {
  id: number;
  task_name: string;
  model_name: string;
  engine_mode: string;
  total_cases: number;
  passed_cases: number;
  avg_quality: number;
  avg_latency_ms: number;
  total_cost_usd: number;
  details: Array<Record<string, unknown>>;
  created_at: string;
}

export interface SystemSettingsPayload {
  claude_configured: boolean;
  settings: {
    primary_model: string;
    compare_model: string;
    similarity_threshold: number;
  };
  services: {
    knowledge_brain: Record<string, unknown>;
    inbox_agent: Record<string, unknown>;
    meeting_scope: Record<string, unknown>;
  };
}
