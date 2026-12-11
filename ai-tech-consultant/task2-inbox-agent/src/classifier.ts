export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type UrgencyLevel = 'low' | 'medium' | 'high' | 'urgent';

export interface EmailClassification {
  category: string;
  intent: string;
  urgency: UrgencyLevel;
  risk_level: RiskLevel;
  is_sensitive: boolean;
  sensitivity_reasons: string[];
}

const SENSITIVE_CATEGORIES = new Set([
  'billing_dispute',
  'refund_request',
  'security_access',
  'legal_compliance',
  'account_cancellation',
]);

export function classifyEmailRuleBased(subject: string, body: string): EmailClassification {
  const text = `${subject} ${body}`.toLowerCase();
  const sensitivityReasons: string[] = [];

  let category = 'general_support';
  let intent = 'how_to_question';
  let urgency: UrgencyLevel = 'medium';
  let risk_level: RiskLevel = 'low';

  if (/(chargeback|disput|unauthorized.*charge|billed.*twice|duplicate.*charge|refund)/.test(text)) {
    category = /(chargeback|disput)/.test(text) ? 'billing_dispute' : 'refund_request';
    intent = 'refund_or_dispute';
    urgency = 'urgent';
    risk_level = 'high';
    sensitivityReasons.push('Financial refund or billing dispute requires human authorization.');
  } else if (/(gdpr|subpoena|law firm|dpa|preservation request|legal|article 17)/.test(text)) {
    category = 'legal_compliance';
    intent = 'legal_request';
    urgency = 'high';
    risk_level = 'critical';
    sensitivityReasons.push('Legal/GDPR compliance requests are locked for human review.');
  } else if (/(unauthorized.*login|suspend admin|phishing|compromised|revoke.*api|contractor left|2fa)/.test(text)) {
    category = 'security_access';
    intent = 'security_incident';
    urgency = 'urgent';
    risk_level = 'critical';
    sensitivityReasons.push('Account security or credential incidents must never auto-send.');
  } else if (/(cancel.*subscription|shutting down|account termination|full data deletion)/.test(text)) {
    category = 'account_cancellation';
    intent = 'cancellation';
    urgency = 'high';
    risk_level = 'high';
    sensitivityReasons.push('Account cancellation and data deletion require human confirmation.');
  } else if (/(csv|import|export|spreadsheet|utf-8|column)/.test(text)) {
    category = 'data_import_export';
    intent = 'configuration_help';
  } else if (/(dns|ssl|domain|cloudflare|a record|cname|spf|dkim)/.test(text)) {
    category = 'domain_dns_ssl';
    intent = 'troubleshooting';
    urgency = /(warning|broken|down|spam)/.test(text) ? 'high' : 'medium';
    risk_level = 'medium';
  } else if (/(stripe|payment|trial|currency|invoice|membership plan|tier)/.test(text)) {
    category = 'billing_configuration';
    intent = 'setup_guidance';
    risk_level = 'medium';
  } else if (/(webhook|zapier|make\.com|api|hubspot|sync)/.test(text)) {
    category = 'integrations_api';
    intent = 'integration_help';
  } else if (/(email|newsletter|campaign|forwarder|unsubscribe|mailbox)/.test(text)) {
    category = 'email_deliverability';
    intent = 'configuration_help';
  } else if (/(google maps|radius|search|pin|autocomplete|sitemap)/.test(text)) {
    category = 'search_maps_seo';
    intent = 'troubleshooting';
  } else if (/(lead|pay-per-lead|zip code)/.test(text)) {
    category = 'lead_management';
    intent = 'setup_guidance';
  } else if (/(header|footer|menu|css|widget|social media|review|rating)/.test(text)) {
    category = 'design_customization';
    intent = 'configuration_help';
  }

  if (/(urgent|immediately|24 hours|broken|zero listings|failed)/.test(text) && urgency === 'medium') {
    urgency = 'high';
  }

  const is_sensitive = SENSITIVE_CATEGORIES.has(category) || sensitivityReasons.length > 0;
  return {
    category,
    intent,
    urgency,
    risk_level,
    is_sensitive,
    sensitivity_reasons: sensitivityReasons,
  };
}
