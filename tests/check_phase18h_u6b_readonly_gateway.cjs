const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const env = {};
fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/).forEach(l => {
  const m = l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
});

const url = env.GOOGLE_SHEETS_GATEWAY_URL || env.GOOGLE_APPS_SCRIPT_GATEWAY_URL;
const secret = env.GOOGLE_SHEETS_GATEWAY_SECRET || '';
const requestId = `u6d-health-${Date.now()}`;
const timestampMs = Date.now();
const payloadJson = JSON.stringify({ action: 'HEALTH_CHECK' });
const signature = crypto
  .createHmac('sha256', secret)
  .update(`${timestampMs}.${requestId}.${payloadJson}`)
  .digest('hex');

(async () => {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, timestampMs, payloadJson, signature }),
      redirect: 'follow'
    });
    const contentType = r.headers.get('content-type') || 'unknown';
    const text = await r.text();
    console.log('HTTP_STATUS:', r.status);
    console.log('CONTENT_TYPE:', contentType);
    try {
      const j = JSON.parse(text);
      console.log('RESPONSE_CLASS:', 'JSON_OBJECT');
      console.log('OK_FLAG:', Boolean(j.ok));
      console.log('CODE:', j.code || 'NONE');
      if (j.data?.spreadsheetName) console.log('SPREADSHEET_NAME:', j.data.spreadsheetName);
      if (Array.isArray(j.data?.tabs)) console.log('TABS_COUNT:', j.data.tabs.length, 'TABS:', j.data.tabs.join(','));
      if (j.error) console.log('ERROR:', String(j.error).slice(0, 80));
    } catch {
      console.log('RESPONSE_CLASS:', contentType.includes('html') ? 'HTML_PAGE' : 'NON_JSON');
    }
  } catch (e) {
    console.error('FETCH_ERR:', e.message);
  }
})();
