/**
 * server.js
 * -----------------------------------------------------------------------
 * Express application entrypoint. Serves the REST API used by the chat
 * widget and (for local development convenience) the static frontend
 * files from ../frontend.
 * -----------------------------------------------------------------------
 */

const path = require('path');
const express = require('express');
const cors = require('cors');
const leadController = require('./leadController');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

/* ------------------------------------------------------------------ */
/*  API routes                                                          */
/* ------------------------------------------------------------------ */

app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Chat flow
app.post('/api/chat/start', leadController.startChat);
app.post('/api/chat/message', leadController.handleMessage);
app.get('/api/chat/session/:sessionId', leadController.getSession);

// Lead management (e.g. for an internal sales dashboard)
app.get('/api/leads', leadController.listLeads);
app.get('/api/leads/:id', leadController.getLead);

/* ------------------------------------------------------------------ */
/*  Static frontend (optional convenience for local development)        */
/* ------------------------------------------------------------------ */

app.use(express.static(path.join(__dirname, '..', 'frontend')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});

/* ------------------------------------------------------------------ */
/*  Error handling                                                      */
/* ------------------------------------------------------------------ */

app.use((req, res) => {
  res.status(404).json({ error: `No route found for ${req.method} ${req.originalUrl}` });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`\n🚀 Lead Gen Chatbot backend running at http://localhost:${PORT}`);
  console.log(`   Widget demo page:  http://localhost:${PORT}/`);
  console.log(`   Health check:      http://localhost:${PORT}/api/health\n`);
});
