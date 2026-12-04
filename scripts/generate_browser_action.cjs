const fs = require('fs');
const path = require('path');

const envPath = path.resolve(__dirname, '..', '.env.local');
const lines = fs.readFileSync(envPath, 'utf8').split('\n');
let email = '';
let password = '';

for (const line of lines) {
  const trimmed = line.trim();
  if (trimmed.startsWith('CRM_ADMIN_EMAIL=')) {
    email = trimmed.substring('CRM_ADMIN_EMAIL='.length).trim().replace(/^["']|["']$/g, '');
  }
  if (trimmed.startsWith('CRM_ADMIN_PASSWORD=')) {
    password = trimmed.substring('CRM_ADMIN_PASSWORD='.length).trim().replace(/^["']|["']$/g, '');
  }
}

const clientScript = `
(async () => {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ${JSON.stringify(email)}, password: ${JSON.stringify(password)} })
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, data: data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
})()
`;

fs.writeFileSync(path.join(__dirname, 'browser_login_action.js'), clientScript, 'utf8');
console.log('browser_login_action.js generated successfully.');
