/**
 * leadController.js
 * -----------------------------------------------------------------------
 * The brain of the chatbot: a small, fully-scripted conversation state
 * machine plus lead scoring, validation, and persistence.
 *
 * HOW THE FLOW WORKS
 * -------------------
 * Each browser session gets a `sessionId` (returned from POST /api/chat/start).
 * The server keeps an in-memory record of {currentStep, answers} for that
 * session. On every POST /api/chat/message, the client sends the sessionId
 * plus the user's reply; the controller validates it, stores the answer,
 * advances `currentStep`, and returns the next bot message(s).
 *
 * The whole script lives in the CONVERSATION_STEPS array below -- to
 * change the questions asked, add a step, or edit the copy, you only
 * need to edit that array (see README "Customization Guide").
 * -----------------------------------------------------------------------
 */

const { v4: uuidv4 } = require('uuid');
const leadModel = require('./leadModel');
const crmService = require('./crmService');

/* ------------------------------------------------------------------ */
/*  In-memory session store                                            */
/* ------------------------------------------------------------------ */
/** sessionId -> { stepIndex, answers, createdAt } */
const sessions = new Map();

/* ------------------------------------------------------------------ */
/*  Validation helpers                                                  */
/* ------------------------------------------------------------------ */

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
// Accepts formats like +1 555-123-4567, (555) 123-4567, 5551234567, +44 20 7946 0958
const PHONE_REGEX = /^\+?[0-9]{1,3}?[-.\s]?\(?[0-9]{2,4}\)?[-.\s]?[0-9]{3,4}[-.\s]?[0-9]{3,4}$/;

function isValidEmail(email) {
  return typeof email === 'string' && EMAIL_REGEX.test(email.trim());
}

function isValidPhone(phone) {
  if (typeof phone !== 'string') return false;
  const digitsOnly = phone.replace(/[^0-9]/g, '');
  return PHONE_REGEX.test(phone.trim()) && digitsOnly.length >= 7 && digitsOnly.length <= 15;
}

function isNonEmptyName(name) {
  return typeof name === 'string' && name.trim().length >= 2 && /^[a-zA-Z\s.'-]+$/.test(name.trim());
}

/* ------------------------------------------------------------------ */
/*  Lead scoring configuration                                         */
/* ------------------------------------------------------------------ */
/**
 * Every qualifying answer maps to a point value. Adjust these numbers
 * (or add new question keys) to change how leads are scored.
 */
const SCORING_RULES = {
  objective: {
    'Ready to buy': 3,
    'Get a demo': 2,
    'Explore pricing': 1,
    'Just browsing': 0,
  },
  budget: {
    'More than $50k': 3,
    '$10k - $50k': 2,
    'Less than $10k': 1,
    'Not sure yet': 0,
  },
  teamSize: {
    '50+ employees': 3,
    '11-50 employees': 2,
    '1-10 employees': 1,
  },
  timeline: {
    Immediately: 3,
    '1-3 months': 2,
    '3-6 months': 1,
    'Just researching': 0,
  },
};

const MAX_SCORE = Object.values(SCORING_RULES).reduce(
  (sum, options) => sum + Math.max(...Object.values(options)),
  0
);

/** Sum the points for every qualifying answer collected so far. */
function calculateScore(answers) {
  let score = 0;
  for (const key of Object.keys(SCORING_RULES)) {
    const answer = answers[key];
    if (answer && Object.prototype.hasOwnProperty.call(SCORING_RULES[key], answer)) {
      score += SCORING_RULES[key][answer];
    }
  }
  return score;
}

/** Turn a numeric score into a High / Medium / Low classification. */
function classifyLead(score) {
  const ratio = score / MAX_SCORE;
  if (ratio >= 0.65) return 'High';
  if (ratio >= 0.3) return 'Medium';
  return 'Low';
}

/* ------------------------------------------------------------------ */
/*  Conversation script                                                */
/* ------------------------------------------------------------------ */
/**
 * Each step describes:
 *  - key:        where the answer gets stored in `answers` (null = no storage, e.g. greeting)
 *  - botMessages: array of bot message strings shown to the user
 *  - inputType:  'quick_reply' | 'text' | 'email' | 'phone' | 'none'
 *  - quickReplies: options shown as buttons (only for inputType 'quick_reply')
 *  - validate:   optional function(value) => true/false for text/email/phone steps
 *  - errorMessage: shown when validate() fails
 */
/**
 * IMPORTANT: each step's `id`/`key` describes the answer THAT step's own
 * `botMessages`/`quickReplies` are asking for. In other words: the bot
 * message shown on screen and the key that captures the visitor's reply
 * to it live on the SAME object. When the visitor replies, the server
 * looks up `CONVERSATION_STEPS[currentIndex]` (the step currently on
 * screen), validates the reply against that step's own rules, and stores
 * it under that step's own `key` — then moves on to the next index.
 */
const CONVERSATION_STEPS = [
  {
    id: 'objective',
    key: 'objective',
    botMessages: [
      "Hi there! 👋 I'm Ava, your virtual assistant.",
      "I'll ask a few quick questions so I can point you to the right resources. What's your main objective today?",
    ],
    inputType: 'quick_reply',
    quickReplies: ['Ready to buy', 'Get a demo', 'Explore pricing', 'Just browsing'],
  },
  {
    id: 'budget',
    key: 'budget',
    botMessages: ['Great, thanks! What budget range are you working with?'],
    inputType: 'quick_reply',
    quickReplies: ['More than $50k', '$10k - $50k', 'Less than $10k', 'Not sure yet'],
  },
  {
    id: 'teamSize',
    key: 'teamSize',
    botMessages: ['Got it. How big is your team?'],
    inputType: 'quick_reply',
    quickReplies: ['1-10 employees', '11-50 employees', '50+ employees'],
  },
  {
    id: 'timeline',
    key: 'timeline',
    botMessages: ["Thanks! And what's your ideal timeline to get started?"],
    inputType: 'quick_reply',
    quickReplies: ['Immediately', '1-3 months', '3-6 months', 'Just researching'],
  },
  {
    id: 'name',
    key: 'name',
    botMessages: [
      "Perfect — I have everything I need to point you in the right direction. Let's get your contact details so a member of our team can follow up.",
      "First, what's your full name?",
    ],
    inputType: 'text',
    validate: isNonEmptyName,
    errorMessage: "That doesn't look like a valid name. Please enter your first and last name (letters only, at least 2 characters).",
  },
  {
    id: 'email',
    key: 'email',
    botMessages: ['Nice to meet you, {name}! What is your work email address?'],
    inputType: 'email',
    validate: isValidEmail,
    errorMessage: 'That email address looks invalid. Please enter a valid email, e.g. name@company.com.',
  },
  {
    id: 'phone',
    key: 'phone',
    botMessages: ["Thanks! Last question — what's the best phone number to reach you at?"],
    inputType: 'phone',
    validate: isValidPhone,
    errorMessage: 'That phone number looks invalid. Please enter a valid number, e.g. +1 555-123-4567.',
  },
  {
    id: 'complete',
    key: null,
    botMessages: [], // populated dynamically in handleMessage() with the lead summary + CTA
    inputType: 'none',
  },
];

function findStepIndexById(id) {
  return CONVERSATION_STEPS.findIndex((s) => s.id === id);
}

/** Fill "{placeholders}" in a bot message using the collected answers. */
function interpolate(message, answers) {
  return message.replace(/\{(\w+)\}/g, (_, k) => (answers[k] !== undefined ? answers[k] : ''));
}

/** Build the JSON shape sent back to the frontend for a given step. */
function buildStepResponse(sessionId, step, answers, extraMessages = []) {
  const messages = [...step.botMessages.map((m) => interpolate(m, answers)), ...extraMessages];
  return {
    sessionId,
    step: step.id,
    messages: messages.map((text) => ({ sender: 'bot', text })),
    inputType: step.inputType,
    quickReplies: step.quickReplies || [],
    done: step.id === 'complete',
  };
}

/* ------------------------------------------------------------------ */
/*  Route handlers                                                      */
/* ------------------------------------------------------------------ */

/** POST /api/chat/start — creates a new session and returns the greeting. */
function startChat(req, res) {
  const sessionId = uuidv4();
  sessions.set(sessionId, { stepIndex: 0, answers: {}, createdAt: new Date().toISOString() });

  const step = CONVERSATION_STEPS[0];
  return res.status(201).json(buildStepResponse(sessionId, step, {}));
}

/** POST /api/chat/message — advances the conversation by one turn. */
async function handleMessage(req, res) {
  const { sessionId, value } = req.body;

  if (!sessionId || !sessions.has(sessionId)) {
    return res.status(400).json({ error: 'Invalid or expired sessionId. Please start a new chat session.' });
  }
  if (value === undefined || value === null || String(value).trim() === '') {
    return res.status(400).json({ error: 'A non-empty "value" field is required.' });
  }

  const session = sessions.get(sessionId);
  const currentStep = CONVERSATION_STEPS[session.stepIndex];

  if (currentStep.id === 'complete') {
    return res.status(200).json(buildStepResponse(sessionId, currentStep, session.answers));
  }

  // Validate quick-reply answers against the allowed option list.
  if (currentStep.inputType === 'quick_reply' && !currentStep.quickReplies.includes(value)) {
    return res.status(422).json({
      error: `"${value}" is not one of the available options.`,
      quickReplies: currentStep.quickReplies,
    });
  }

  // Validate free-text / email / phone answers.
  if (typeof currentStep.validate === 'function' && !currentStep.validate(value)) {
    return res.status(422).json({ error: currentStep.errorMessage });
  }

  // Store the answer under its key.
  if (currentStep.key) {
    session.answers[currentStep.key] = String(value).trim();
  }

  // Advance to the next step.
  session.stepIndex += 1;
  let nextStep = CONVERSATION_STEPS[session.stepIndex];

  // Special case: once phone number is captured, finalize the lead.
  if (currentStep.id === 'phone') {
    const score = calculateScore(session.answers);
    const classification = classifyLead(score);
    const lead = {
      id: uuidv4(),
      sessionId,
      name: session.answers.name,
      email: session.answers.email,
      phone: session.answers.phone,
      answers: {
        objective: session.answers.objective,
        budget: session.answers.budget,
        teamSize: session.answers.teamSize,
        timeline: session.answers.timeline,
      },
      score,
      maxScore: MAX_SCORE,
      classification,
      createdAt: new Date().toISOString(),
    };

    leadModel.addLead(lead);
    // Fire-and-forget style, but we await so the API response can report status.
    const integrationResult = await crmService.notifyAllChannels(lead);

    const summary =
      `Here's a quick summary of what I've got:\n` +
      `• Name: ${lead.name}\n` +
      `• Email: ${lead.email}\n` +
      `• Phone: ${lead.phone}\n` +
      `• Objective: ${lead.answers.objective}\n` +
      `• Budget: ${lead.answers.budget}\n` +
      `• Team size: ${lead.answers.teamSize}\n` +
      `• Timeline: ${lead.answers.timeline}\n\n` +
      `You've been classified as a ${lead.classification.toUpperCase()}-intent lead (score ${lead.score}/${lead.maxScore}). ` +
      `A member of our team will reach out shortly!`;

    const cta = 'Ready to talk sooner? Book a meeting here: https://calendly.com/your-team/intro-call';
    const closing = "That's everything I need for now — feel free to start a new conversation any time. Have a great day! 👋";

    const response = buildStepResponse(sessionId, nextStep, session.answers, [summary, cta, closing]);
    response.lead = lead;
    response.integrations = integrationResult;
    return res.status(200).json(response);
  }

  return res.status(200).json(buildStepResponse(sessionId, nextStep, session.answers));
}

/** GET /api/chat/session/:sessionId — debugging/inspection helper. */
function getSession(req, res) {
  const { sessionId } = req.params;
  if (!sessions.has(sessionId)) {
    return res.status(404).json({ error: 'Session not found.' });
  }
  const session = sessions.get(sessionId);
  return res.status(200).json({
    sessionId,
    currentStep: CONVERSATION_STEPS[session.stepIndex].id,
    answers: session.answers,
    createdAt: session.createdAt,
  });
}

/** GET /api/leads — list every captured lead (e.g. for an internal dashboard). */
function listLeads(req, res) {
  const leads = leadModel.getAllLeads();
  return res.status(200).json({ count: leads.length, leads });
}

/** GET /api/leads/:id — fetch a single lead. */
function getLead(req, res) {
  const lead = leadModel.getLeadById(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found.' });
  return res.status(200).json({ lead });
}

module.exports = {
  startChat,
  handleMessage,
  getSession,
  listLeads,
  getLead,
  // exported for unit testing / reuse
  isValidEmail,
  isValidPhone,
  isNonEmptyName,
  calculateScore,
  classifyLead,
  MAX_SCORE,
};
