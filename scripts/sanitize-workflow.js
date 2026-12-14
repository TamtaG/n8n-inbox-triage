#!/usr/bin/env node
// Strip everything instance- or person-specific from an n8n workflow export
// so it can be committed. Usage: node scripts/sanitize-workflow.js raw.json > out.json
const fs = require('fs');

const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const wf = Array.isArray(input) ? input[0] : input;

// Keep only portable top-level fields.
const out = {
  name: wf.name,
  nodes: wf.nodes,
  connections: wf.connections,
  settings: wf.settings ?? {},
  active: false,
  tags: (wf.tags ?? []).map((t) => ({ name: t.name })),
};

const PLACEHOLDER_SHEET = 'YOUR_GOOGLE_SHEET_ID';

for (const node of out.nodes) {
  // Credential references: remove; you re-select your own credential after import.
  delete node.credentials;
  // Instance-generated ids; n8n recreates them on import.
  delete node.webhookId;
  delete node.id;

  const p = node.parameters ?? {};
  if (node.type === 'n8n-nodes-base.telegram' && 'chatId' in p) {
    p.chatId = 'YOUR_TELEGRAM_CHAT_ID';
  }
  if (node.type === 'n8n-nodes-base.googleSheets' && p.documentId) {
    p.documentId = { __rl: true, mode: 'id', value: PLACEHOLDER_SHEET };
  }
  if (node.type === 'n8n-nodes-base.googleSheets' && p.sheetName && typeof p.sheetName === 'object') {
    p.sheetName = { __rl: true, mode: 'name', value: p.sheetName.cachedResultName || 'Sheet1' };
  }
}

process.stdout.write(JSON.stringify(out, null, 2) + '\n');
