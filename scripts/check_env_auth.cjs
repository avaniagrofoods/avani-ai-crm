const fs = require('fs');
const crypto = require('crypto');

const envPath = '.env.local';
if (!fs.existsSync(envPath)) {
  console.log('No .env.local found');
  process.exit(1);
}

let content = fs.readFileSync(envPath, 'utf8');
const lines = content.split('\n');
let hasSessionSecret = false;
let sessionSecretValid = false;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i].trim();
  if (line.startsWith('SESSION_SECRET=')) {
    hasSessionSecret = true;
    const val = line.substring('SESSION_SECRET='.length).trim().replace(/^["']|["']$/g, '');
    if (val.length >= 32) {
      sessionSecretValid = true;
    }
  }
}

if (!hasSessionSecret || !sessionSecretValid) {
  const newSecret = crypto.randomBytes(32).toString('hex');
  if (hasSessionSecret) {
    content = content.replace(/SESSION_SECRET=.*/, `SESSION_SECRET="${newSecret}"`);
  } else {
    content += `\nSESSION_SECRET="${newSecret}"\n`;
  }
  fs.writeFileSync(envPath, content, 'utf8');
  console.log('[SECURITY] Generated cryptographically secure 64-char SESSION_SECRET and wrote to .env.local');
} else {
  console.log('[SECURITY] SESSION_SECRET is already present and >= 32 characters');
}
