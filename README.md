# Lead Generation Chatbot

An end-to-end, embeddable lead-generation chat widget with a Node.js/Express
backend. The bot greets visitors, asks qualifying questions, scores the
lead's intent, captures validated contact details, persists the lead, and
simulates pushing it into a CRM and notifying a team Slack channel.

---

## 1. Project Overview

**Key features**

- 💬 **Embeddable floating chat widget** — vanilla HTML/CSS/JS, no build step, drop into any page.
- 🧭 **Scripted conversational flow** — greeting → qualification (objective, budget, team size, timeline) → contact capture (name, email, phone) → confirmation + CTA.
- 🎯 **Lead scoring engine** — every qualifying answer carries a point value; leads are automatically classified as **High / Medium / Low** intent.
- ✅ **Server- and client-side validation** — email and phone formats are checked both in the browser (for instant feedback) and on the server (source of truth).
- 💾 **Persistent lead storage** — captured leads are saved to `data/leads.json` (swappable for a real database).
- 🔗 **Mock CRM & Slack integration** — `crmService.js` simulates a HubSpot/Salesforce push and a Slack notification, with a real-webhook mode available via environment variables.
- ⌨️ **Typing indicators & quick-reply buttons** — for a natural, guided conversational feel.
- 📊 **Lead inspection API** — `GET /api/leads` for building an internal sales dashboard.

---

## 2. Prerequisites & Tech Stack

| Layer      | Technology                                   |
|------------|-----------------------------------------------|
| Backend    | Node.js (v18+), Express 4, `uuid`, `cors`     |
| Frontend   | Vanilla HTML5, CSS3, JavaScript (no framework/build step required) |
| Storage    | Flat-file JSON store (`data/leads.json`), trivially swappable for MongoDB/PostgreSQL |
| Integrations | Mock CRM webhook + mock Slack Incoming Webhook (real endpoints supported via env vars) |

**System requirements**

- [Node.js](https://nodejs.org/) v18 or later (uses the built-in `fetch` API)
- npm v9+ (bundled with Node)
- A modern browser (Chrome, Firefox, Edge, Safari) to view the widget

---

## 3. Installation & Setup Guide

```bash
# 1. Unzip / clone the project, then move into the backend folder
cd lead-gen-chatbot/backend

# 2. Install dependencies
npm install

# 3. (Optional) Configure real integrations — see section 6.
#    If skipped, the app runs fully offline using mocked integrations.
cp .env.example .env    # create this file yourself if you want real webhooks

# 4. Start the server
npm start
# or, for auto-reload during development:
npm run dev
```

The server starts on **http://localhost:3000** by default (override with the
`PORT` environment variable) and:

- Serves the API under `/api/*`
- Serves the demo page + chat widget at `/` (from the `frontend/` folder)

Open **http://localhost:3000** in your browser, click the chat bubble in the
bottom-right corner, and walk through the conversation.

> **Embedding on a real site:** copy `frontend/index.html`'s
> `<div id="lgc-widget-root">...</div>` markup, plus `style.css` and `app.js`,
> into your own page. Update `API_BASE_URL` at the top of `app.js` if the
> widget is hosted on a different origin than the backend.

---

## 4. API Documentation

Base URL: `http://localhost:3000`

### `GET /api/health`
Health check.

**Response `200`**
```json
{ "status": "ok", "timestamp": "2026-09-20T12:00:00.000Z" }
```

---

### `POST /api/chat/start`
Starts a new chat session and returns the greeting + first question.

**Request body:** none

**Response `201`**
```json
{
  "sessionId": "d290f1ee-6c54-4b01-90e6-d701748f0851",
  "step": "greeting",
  "messages": [
    { "sender": "bot", "text": "Hi there! 👋 I'm Ava, your virtual assistant." },
    { "sender": "bot", "text": "I'll ask a few quick questions so I can point you to the right resources. What's your main objective today?" }
  ],
  "inputType": "quick_reply",
  "quickReplies": ["Ready to buy", "Get a demo", "Explore pricing", "Just browsing"],
  "done": false
}
```

---

### `POST /api/chat/message`
Submits the user's answer for the current step and returns the next step.

**Request body**
```json
{ "sessionId": "d290f1ee-6c54-4b01-90e6-d701748f0851", "value": "Ready to buy" }
```

**Response `200`** (mid-conversation example)
```json
{
  "sessionId": "d290f1ee-6c54-4b01-90e6-d701748f0851",
  "step": "objective",
  "messages": [
    { "sender": "bot", "text": "Great, thanks! What budget range are you working with?" }
  ],
  "inputType": "quick_reply",
  "quickReplies": ["More than $50k", "$10k - $50k", "Less than $10k", "Not sure yet"],
  "done": false
}
```

**Response `200`** (final step — after phone number is submitted)
```json
{
  "sessionId": "d290f1ee-6c54-4b01-90e6-d701748f0851",
  "step": "contact_phone",
  "messages": [
    { "sender": "bot", "text": "Here's a quick summary of what I've got:\n• Name: Jane Doe\n..." },
    { "sender": "bot", "text": "Ready to talk sooner? Book a meeting here: https://calendly.com/your-team/intro-call" }
  ],
  "inputType": "none",
  "quickReplies": [],
  "done": false,
  "lead": {
    "id": "b7f2...",
    "name": "Jane Doe",
    "email": "jane@company.com",
    "phone": "+1 555-123-4567",
    "answers": {
      "objective": "Ready to buy",
      "budget": "More than $50k",
      "teamSize": "50+ employees",
      "timeline": "Immediately"
    },
    "score": 12,
    "maxScore": 12,
    "classification": "High",
    "createdAt": "2026-09-20T12:05:00.000Z"
  },
  "integrations": {
    "crmResult": { "ok": true, "mocked": true, "payload": { "...": "..." } },
    "slackResult": { "ok": true, "mocked": true, "text": "..." }
  }
}
```

**Error responses**
| Status | Cause                                             |
|--------|----------------------------------------------------|
| `400`  | Missing/invalid `sessionId` or empty `value`        |
| `422`  | Failed validation (bad email/phone/name, or an invalid quick-reply option) |

```json
{ "error": "That email address looks invalid. Please enter a valid email, e.g. name@company.com." }
```

---

### `GET /api/chat/session/:sessionId`
Debug/inspection endpoint — returns the raw in-progress session state.

**Response `200`**
```json
{
  "sessionId": "d290f1ee-6c54-4b01-90e6-d701748f0851",
  "currentStep": "contact_email",
  "answers": { "objective": "Ready to buy", "budget": "More than $50k" },
  "createdAt": "2026-09-20T12:00:00.000Z"
}
```

---

### `GET /api/leads`
Lists every persisted lead, newest first.

**Response `200`**
```json
{ "count": 1, "leads": [ { "id": "b7f2...", "name": "Jane Doe", "...": "..." } ] }
```

### `GET /api/leads/:id`
Fetch a single lead by id.

**Response `200`**
```json
{ "lead": { "id": "b7f2...", "name": "Jane Doe", "...": "..." } }
```
**Response `404`**
```json
{ "error": "Lead not found." }
```

---

## 5. Folder Structure

```
lead-gen-chatbot/
├── backend/
│   ├── server.js           # Express app entrypoint & route wiring
│   ├── leadController.js   # Conversation state machine, scoring, validation
│   ├── leadModel.js        # JSON file-backed persistence layer
│   ├── crmService.js       # Mock CRM push + Slack notification service
│   └── package.json
├── frontend/
│   ├── index.html          # Demo host page + chat widget markup
│   ├── style.css           # Floating widget styling (responsive)
│   └── app.js               # Widget state machine, API calls, rendering
├── data/
│   └── leads.json          # Persisted leads (flat-file store)
└── README.md
```

---

## 6. Customization Guide

### Change the conversation script / questions
Everything the bot says and asks lives in the `CONVERSATION_STEPS` array at
the top of `backend/leadController.js`. Each step defines:

```js
{
  id: 'budget',                 // unique step id
  key: 'budget',                 // where the answer is stored
  botMessages: ['Got it. How big is your team?'],
  inputType: 'quick_reply',      // 'quick_reply' | 'text' | 'email' | 'phone' | 'none'
  quickReplies: ['1-10 employees', '11-50 employees', '50+ employees'],
}
```

To add a new qualifying question, insert a new object into the array (and,
if it should affect scoring, add a matching entry to `SCORING_RULES`). To
edit the copy of an existing message, just change the `botMessages` strings
— `{name}`-style placeholders are interpolated from previously collected
answers.

### Change the lead scoring rules
Edit `SCORING_RULES` in `backend/leadController.js`:

```js
const SCORING_RULES = {
  objective: { 'Ready to buy': 3, 'Get a demo': 2, 'Explore pricing': 1, 'Just browsing': 0 },
  budget: { 'More than $50k': 3, '$10k - $50k': 2, 'Less than $10k': 1, 'Not sure yet': 0 },
  // add or edit categories here
};
```

The High/Medium/Low thresholds (as a percentage of the maximum possible
score) are set in `classifyLead()` — adjust the `0.65` / `0.3` cutoffs to
make qualification stricter or looser.

### Change contact-detail validation rules
`isValidEmail`, `isValidPhone`, and `isNonEmptyName` near the top of
`backend/leadController.js` control server-side validation. The matching
regexes in `frontend/app.js` (`EMAIL_REGEX`, `PHONE_REGEX`) provide instant
client-side feedback — keep both in sync if you change the rules.

### Connect a real CRM
In `backend/crmService.js`, set the `CRM_WEBHOOK_URL` environment variable
to your real HubSpot/Salesforce (or Zapier/Make) webhook endpoint:

```bash
export CRM_WEBHOOK_URL="https://api.hubapi.com/your-real-endpoint"
```

When set, `pushToCRM()` automatically performs a real `fetch()` POST instead
of logging a mocked payload — no other code changes required. Adjust the
`payload.properties` object to match your CRM's expected field names.

### Connect a real Slack channel
Create a [Slack Incoming Webhook](https://api.slack.com/messaging/webhooks)
and set:

```bash
export SLACK_WEBHOOK_URL="https://hooks.slack.com/services/XXX/YYY/ZZZ"
```

`sendSlackNotification()` will then POST the real notification instead of
logging it to the console.

### Swap the storage layer for a real database
Only `backend/leadModel.js` needs to change. Keep the exported function
signatures (`addLead`, `getAllLeads`, `getLeadById`, `updateLead`,
`deleteLead`) identical and re-implement their bodies using your database
client of choice (e.g. Mongoose for MongoDB, `pg` for PostgreSQL) —
`leadController.js` does not need any changes.

### Restyle the widget
All widget visuals live in `frontend/style.css`, scoped under
`#lgc-widget-root`. Colors are centered around `#4f46e5` (indigo) — search
and replace that value to re-theme the widget to your personal brand.

---

## 7. Notes on Production Readiness

- Sessions are currently stored **in-memory** (`Map`) inside
  `leadController.js`, which is fine for a single-process demo but will not
  survive a server restart or scale across multiple instances. For
  production, back sessions with Redis or a database table keyed by
  `sessionId`.
- Add rate limiting (e.g. `express-rate-limit`) to the `/api/chat/*` routes
  before exposing this publicly.
- Consider adding CAPTCHA or honeypot fields to the contact-capture step to
  reduce spam or bot submission.
