const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const manifestPath = path.resolve('backups/phase18q_preflight_backup/recovery_manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error('[ERROR] Manifest not found:', manifestPath);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
let matched = 0;
let failed = 0;

console.log('=== VERIFYING PHASE 18Q PREFLIGHT BACKUP INTEGRITY ===');
console.log(`Anchor commit: ${manifest.gitBaselineCommit}`);
console.log(`Created at: ${manifest.timestamp}`);
console.log(`Files tracked: ${manifest.totalFiles}\n`);

for (const [relPath, fileInfo] of Object.entries(manifest.files)) {
  if (!fs.existsSync(relPath)) {
    console.error(`[MISSING] ${relPath}`);
    failed++;
    continue;
  }
  const content = fs.readFileSync(relPath);
  const actualHash = crypto.createHash('sha256').update(content).digest('hex');
  if (actualHash === fileInfo.sha256) {
    console.log(`[PASS] ${relPath} -> Hash verified (${fileInfo.sha256.slice(0, 16)}...)`);
    matched++;
  } else {
    console.error(`[MISMATCH] ${relPath}`);
    console.error(`  Expected: ${fileInfo.sha256}`);
    console.error(`  Actual:   ${actualHash}`);
    failed++;
  }
}

console.log(`\nResult: ${matched}/${manifest.totalFiles} matched, ${failed} failed.`);
if (failed > 0) process.exit(1);
