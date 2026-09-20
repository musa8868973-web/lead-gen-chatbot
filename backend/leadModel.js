/**
 * leadModel.js
 * -----------------------------------------------------------------------
 * A tiny file-backed "database" for captured leads.
 *
 * In production you would swap this module out for a real database
 * (MongoDB, PostgreSQL, etc.) without touching any other part of the
 * codebase, because leadController.js only ever talks to the functions
 * exported here.
 * -----------------------------------------------------------------------
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'leads.json');

/** Make sure the data directory & file exist before we try to use them. */
function ensureStoreExists() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, '[]', 'utf-8');
  }
}

/** Read every lead currently persisted to disk. */
function readLeads() {
  ensureStoreExists();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    return JSON.parse(raw || '[]');
  } catch (err) {
    console.error('[leadModel] Failed to read leads.json, resetting store:', err.message);
    fs.writeFileSync(DATA_FILE, '[]', 'utf-8');
    return [];
  }
}

/** Overwrite the entire leads collection on disk. */
function writeLeads(leads) {
  ensureStoreExists();
  fs.writeFileSync(DATA_FILE, JSON.stringify(leads, null, 2), 'utf-8');
}

/** Append a new lead record and persist it. Returns the stored lead. */
function addLead(lead) {
  const leads = readLeads();
  leads.push(lead);
  writeLeads(leads);
  return lead;
}

/** Return every lead, newest first. */
function getAllLeads() {
  return readLeads().sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );
}

/** Find a single lead by its id. */
function getLeadById(id) {
  return readLeads().find((lead) => lead.id === id) || null;
}

/** Update an existing lead (merge patch) and persist it. */
function updateLead(id, patch) {
  const leads = readLeads();
  const index = leads.findIndex((lead) => lead.id === id);
  if (index === -1) return null;
  leads[index] = { ...leads[index], ...patch, updatedAt: new Date().toISOString() };
  writeLeads(leads);
  return leads[index];
}

/** Delete a lead by id. Returns true if a record was removed. */
function deleteLead(id) {
  const leads = readLeads();
  const filtered = leads.filter((lead) => lead.id !== id);
  const changed = filtered.length !== leads.length;
  if (changed) writeLeads(filtered);
  return changed;
}

module.exports = {
  readLeads,
  writeLeads,
  addLead,
  getAllLeads,
  getLeadById,
  updateLead,
  deleteLead,
};
