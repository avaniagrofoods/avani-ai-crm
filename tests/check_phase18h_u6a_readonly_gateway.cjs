const fs = require('fs');
const path = require('path');

const env = {};
fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/).forEach(l => {
  const m = l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
});

const url = env.GOOGLE_APPS_SCRIPT_GATEWAY_URL;
(async () => {
  try {
    const r = await fetch(url, { method: 'GET', redirect: 'follow' });
    const text = await r.text();
    console.log('HTTP_STATUS:', r.status);
    try {
      const j = JSON.parse(text);
      console.log('JSON_KEYS:', Object.keys(j).join(','));
      if (j.tabs) console.log('TABS:', Array.isArray(j.tabs) ? j.tabs.join(',') : Object.keys(j.tabs).join(','));
      if (j.status) console.log('GATEWAY_STATUS:', j.status);
    } catch {
      console.log('RESPONSE_SNIPPET:', text.slice(0, 120).replace(/[\r\n]+/g, ' '));
    }
  } catch (e) {
    console.error('FETCH_ERR:', e.message);
  }
})();
