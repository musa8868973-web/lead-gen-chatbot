/**
 * crmService.js
 * -----------------------------------------------------------------------
 * Simulated third-party integrations.
 *
 * In a real deployment, `pushToCRM` would call the HubSpot / Salesforce
 * REST API with an API key, and `sendSlackNotification` would POST to a
 * real Slack Incoming Webhook URL. Both are mocked here so the project
 * runs completely offline, but the interfaces are written the way a real
 * integration would be, so swapping in real credentials later is a
 * drop-in change (see the README "Customization Guide" section).
 * -----------------------------------------------------------------------
 */

const CRM_WEBHOOK_URL = process.env.CRM_WEBHOOK_URL || null;
const SLACK_WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL || null;

/**
 * Simulates pushing a captured lead into a CRM (HubSpot/Salesforce style).
 * If CRM_WEBHOOK_URL is set in the environment, a real HTTP POST is made.
 * Otherwise, the payload is logged to the console as a mock integration.
 */
async function pushToCRM(lead) {
  const payload = {
    source: 'lead-gen-chatbot',
    properties: {
      firstname: lead.name,
      email: lead.email,
      phone: lead.phone,
      lead_status: lead.classification,
      lead_score: lead.score,
      objective: lead.answers.objective,
      budget: lead.answers.budget,
      team_size: lead.answers.teamSize,
      timeline: lead.answers.timeline,
      captured_at: lead.createdAt,
    },
  };

  if (!CRM_WEBHOOK_URL) {
    console.log('\n[MOCK CRM PUSH] No CRM_WEBHOOK_URL configured. Simulated payload:');
    console.log(JSON.stringify(payload, null, 2));
    return { ok: true, mocked: true, payload };
  }

  try {
    const response = await fetch(CRM_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { ok: response.ok, mocked: false, status: response.status };
  } catch (err) {
    console.error('[crmService] Failed to push lead to CRM webhook:', err.message);
    return { ok: false, mocked: false, error: err.message };
  }
}

/**
 * Simulates a Slack (or generic team-chat) notification whenever a new
 * lead completes the chatbot flow. If SLACK_WEBHOOK_URL is set, a real
 * Slack Incoming Webhook POST is made; otherwise it is logged.
 */
async function sendSlackNotification(lead) {
  const text =
    `:tada: *New ${lead.classification} intent lead captured!*\n` +
    `*Name:* ${lead.name}\n` +
    `*Email:* ${lead.email}\n` +
    `*Phone:* ${lead.phone}\n` +
    `*Objective:* ${lead.answers.objective}\n` +
    `*Budget:* ${lead.answers.budget}\n` +
    `*Team size:* ${lead.answers.teamSize}\n` +
    `*Timeline:* ${lead.answers.timeline}\n` +
    `*Score:* ${lead.score}/12`;

  if (!SLACK_WEBHOOK_URL) {
    console.log('\n[MOCK SLACK NOTIFICATION] No SLACK_WEBHOOK_URL configured. Message would be:');
    console.log(text);
    return { ok: true, mocked: true, text };
  }

  try {
    const response = await fetch(SLACK_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    return { ok: response.ok, mocked: false, status: response.status };
  } catch (err) {
    console.error('[crmService] Failed to send Slack notification:', err.message);
    return { ok: false, mocked: false, error: err.message };
  }
}

/** Convenience helper that fires both integrations and never throws. */
async function notifyAllChannels(lead) {
  const [crmResult, slackResult] = await Promise.all([
    pushToCRM(lead).catch((err) => ({ ok: false, error: err.message })),
    sendSlackNotification(lead).catch((err) => ({ ok: false, error: err.message })),
  ]);
  return { crmResult, slackResult };
}

module.exports = {
  pushToCRM,
  sendSlackNotification,
  notifyAllChannels,
};
