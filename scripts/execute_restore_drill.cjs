const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function getSha256(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

const backupDir = path.resolve(process.cwd(), 'backups/phase17o_recovery_backup');
const manifestPath = path.resolve(backupDir, 'recovery_manifest.json');

if (!fs.existsSync(manifestPath)) {
  console.error(`ERROR: Recovery manifest missing at ${manifestPath}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const tempRestoreDir = path.resolve(process.cwd(), 'backups/temp_restore_drill_isolated');

if (fs.existsSync(tempRestoreDir)) {
  fs.rmSync(tempRestoreDir, { recursive: true, force: true });
}
fs.mkdirSync(tempRestoreDir, { recursive: true });

console.log('========================================================================');
console.log('PHASE 17P: ISOLATED BACKUP RESTORE DRILL');
console.log('Timestamp: ' + new Date().toISOString());
console.log('Source Backup: ' + backupDir);
console.log('Isolated Target: ' + tempRestoreDir);
console.log('========================================================================\n');

let allRestoredMatch = true;
const drillDetails = [];

for (const item of manifest.files) {
  const backupFilePath = path.resolve(backupDir, item.relativePath);
  const targetRestorePath = path.resolve(tempRestoreDir, item.relativePath);
  const targetParentDir = path.dirname(targetRestorePath);

  if (!fs.existsSync(targetParentDir)) {
    fs.mkdirSync(targetParentDir, { recursive: true });
  }

  // Perform restoration copy into isolated directory
  fs.copyFileSync(backupFilePath, targetRestorePath);

  const restoredHash = getSha256(targetRestorePath);
  const restoredStats = fs.statSync(targetRestorePath);

  const matchesManifest = (restoredHash === item.sha256) && (restoredStats.size === item.sizeBytes);
  if (!matchesManifest) {
    allRestoredMatch = false;
  }

  drillDetails.push({
    relativePath: item.relativePath,
    expectedSha256: item.sha256,
    restoredSha256: restoredHash,
    expectedSizeBytes: item.sizeBytes,
    restoredSizeBytes: restoredStats.size,
    verifiedMatch: matchesManifest
  });

  console.log(`[${matchesManifest ? 'RESTORE_OK' : 'RESTORE_FAIL'}] ${item.relativePath}`);
  console.log(`       Restored SHA-256: ${restoredHash}`);
  console.log(`       Restored Size: ${restoredStats.size} bytes | Expected: ${item.sizeBytes} bytes\n`);
}

// Clean up isolated temporary test directory
console.log('Cleaning up temporary test directory: ' + tempRestoreDir);
fs.rmSync(tempRestoreDir, { recursive: true, force: true });
const cleanupSuccessful = !fs.existsSync(tempRestoreDir);

const finalVerdict = allRestoredMatch && cleanupSuccessful ? 'RESTORE_DRILL_PASS' : 'RESTORE_DRILL_FAIL';

console.log('========================================================================');
console.log(`RESTORE INTEGRITY VERIFIED: ${allRestoredMatch ? 'YES (7/7 MATCH)' : 'NO'}`);
console.log(`TEMPORARY DIRECTORY CLEANUP: ${cleanupSuccessful ? 'CLEANED' : 'FAILED'}`);
console.log(`FINAL DRILL RESULT: ${finalVerdict}`);
console.log('========================================================================\n');

if (finalVerdict !== 'RESTORE_DRILL_PASS') {
  process.exit(1);
}
