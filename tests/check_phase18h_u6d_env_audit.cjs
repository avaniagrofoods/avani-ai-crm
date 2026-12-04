const fs = require('fs');
const path = require('path');

const env = {};
fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/).forEach(l => {
  const m = l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
});

const keys = [
  'CRM_ADMIN_PASSWORD',
  'CRM_SESSION_SECRET',
  'GOOGLE_SHEETS_GATEWAY_SECRET',
  'GOOGLE_SHEETS_GATEWAY_URL',
  'GOOGLE_APPS_SCRIPT_GATEWAY_URL',
  'GOOGLE_SHEETS_TEST_SPREADSHEET_ID',
  'WHATSAPP_ACCESS_TOKEN'
];

for (const k of keys) {
  const v = env[k];
  const isUrl = v ? /^https?:\/\//i.test(v) : false;
  console.log(`${k}: ${v ? `SET (len=${v.length}, isUrl=${isUrl})` : 'NOT_SET'}`);
}
