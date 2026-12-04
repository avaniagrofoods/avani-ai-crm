const fs = require('fs');

const envPath = '.env.local';
const lines = fs.readFileSync(envPath, 'utf8').split('\n');
const env = {};
for (const line of lines) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const idx = trimmed.indexOf('=');
  if (idx !== -1) {
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    env[key] = val;
  }
}

async function testLogin() {
  const email = env.CRM_ADMIN_EMAIL;
  const password = env.CRM_ADMIN_PASSWORD;

  console.log(`[TEST] Submitting login request for: ${email}`);

  const res = await fetch('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Host': 'localhost:3000'
    },
    body: JSON.stringify({ email, password })
  });

  const status = res.status;
  const cookies = res.headers.get('set-cookie');
  const body = await res.json().catch(() => null);

  console.log(`[RESULT] HTTP Status: ${status}`);
  console.log(`[RESULT] Response Body:`, JSON.stringify(body));
  console.log(`[RESULT] Cookie Present:`, Boolean(cookies && cookies.includes('avani_crm_session')));
  if (cookies) {
    console.log(`[RESULT] Cookie Attributes:`, cookies.split(';').filter(part => !part.includes('avani_crm_session=')).map(s => s.trim()).join('; '));
  }
}

testLogin().catch(err => {
  console.error('[FAIL]', err);
  process.exit(1);
});
