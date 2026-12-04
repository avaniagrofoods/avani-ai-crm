const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CRM_ROOT = path.resolve(__dirname, '..');
const BACKUP_DIR = path.join(CRM_ROOT, 'backups', 'phase18h_recovery_backup');
const manifestPath = path.join(BACKUP_DIR, 'recovery_manifest.json');

console.log('========================================================================');
console.log('   AVANI AI CRM — PHASE 18H RECOVERY MANIFEST INTEGRITY VERIFICATION    ');
console.log('========================================================================\n');

if (!fs.existsSync(manifestPath)) {
  console.error(`[ERROR] Manifest not found at: ${manifestPath}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
console.log(`Manifest Timestamp:        ${manifest.timestamp}`);
console.log(`Project:                   ${manifest.project}`);
console.log(`Git Branch:                ${manifest.gitBranch}`);
console.log(`Git Baseline Commit Anchor: ${manifest.gitBaselineCommit}`);
console.log(`Total Tracked Files:       ${manifest.totalFiles}\n`);

let passedCount = 0;
let failedCount = 0;

for (const [relPath, info] of Object.entries(manifest.files)) {
  const currentPath = path.join(CRM_ROOT, relPath);
  const backupFilePath = path.join(BACKUP_DIR, info.backupFile);

  if (!fs.existsSync(currentPath)) {
    console.error(`[FAIL] Current source file missing: ${relPath}`);
    failedCount++;
    continue;
  }
  if (!fs.existsSync(backupFilePath)) {
    console.error(`[FAIL] Backup copy missing: ${backupFilePath}`);
    failedCount++;
    continue;
  }

  const currentSha = crypto.createHash('sha256').update(fs.readFileSync(currentPath)).digest('hex');
  const backupSha = crypto.createHash('sha256').update(fs.readFileSync(backupFilePath)).digest('hex');

  const matchesManifest = (currentSha === info.sha256);
  const matchesBackup = (currentSha === backupSha);

  if (matchesManifest && matchesBackup) {
    console.log(`[PASS] ${relPath}`);
    console.log(`       SHA-256: ${currentSha.substring(0, 24)}... (MATCH)`);
    passedCount++;
  } else {
    console.error(`[FAIL] Hash mismatch for: ${relPath}`);
    console.error(`       Current:  ${currentSha}`);
    console.error(`       Manifest: ${info.sha256}`);
    console.error(`       Backup:   ${backupSha}`);
    failedCount++;
  }
}

console.log('\n========================================================================');
console.log(`VERIFICATION RESULT: ${passedCount}/${manifest.totalFiles} FILES MATCH 100%`);
console.log(`FAILED COUNT:        ${failedCount}`);
console.log('========================================================================');

if (failedCount > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
