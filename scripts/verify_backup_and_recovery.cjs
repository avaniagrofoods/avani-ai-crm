const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const files = [
  'src/app/api/leads/[id]/application/route.ts',
  'src/app/campaigns/page.tsx',
  'src/app/leads/page.tsx',
  'src/app/page.tsx',
  'src/components/layout/sidebar.tsx',
  'src/lib/chatmitra.ts',
  'src/lib/google-sheets/customer-repository.ts'
];

function getSha256(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

const backupDir = path.resolve(process.cwd(), 'backups/phase17o_recovery_backup');
if (!fs.existsSync(backupDir)) {
  fs.mkdirSync(backupDir, { recursive: true });
}

const manifest = {
  timestamp: new Date().toISOString(),
  gitBaselineCommit: '3114219',
  branch: 'release/apr009-crm-hardening',
  backupLocation: backupDir,
  files: []
};

console.log('========================================================================');
console.log('PHASE 17O: GIT RECOVERY BACKUP & CHECKSUM VERIFICATION');
console.log('========================================================================\n');

let allMatch = true;

files.forEach((relPath) => {
  const srcPath = path.resolve(process.cwd(), relPath);
  if (!fs.existsSync(srcPath)) {
    console.error(`File missing: ${srcPath}`);
    allMatch = false;
    return;
  }

  const srcHash = getSha256(srcPath);
  const srcStats = fs.statSync(srcPath);

  // Target backup path
  const destPath = path.resolve(backupDir, relPath);
  const destParent = path.dirname(destPath);
  if (!fs.existsSync(destParent)) {
    fs.mkdirSync(destParent, { recursive: true });
  }

  // Copy to backup
  fs.copyFileSync(srcPath, destPath);
  const backupHash = getSha256(destPath);
  const backupStats = fs.statSync(destPath);

  const matched = srcHash === backupHash && srcStats.size === backupStats.size;
  if (!matched) allMatch = false;

  console.log(`[${matched ? 'VERIFIED' : 'MISMATCH'}] ${relPath}`);
  console.log(`       SHA-256: ${srcHash}`);
  console.log(`       Size: ${srcStats.size} bytes | Backup: ${backupStats.size} bytes\n`);

  manifest.files.push({
    relativePath: relPath,
    sizeBytes: srcStats.size,
    sha256: srcHash,
    backupSha256: backupHash,
    verifiedMatch: matched
  });
});

manifest.allVerified = allMatch;
fs.writeFileSync(path.resolve(backupDir, 'recovery_manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

console.log('========================================================================');
console.log(`ALL 7 MODIFIED FILES BACKED UP AND VERIFIED: ${allMatch ? 'SUCCESS' : 'FAILED'}`);
console.log(`MANIFEST SAVED TO: ${path.resolve(backupDir, 'recovery_manifest.json')}`);
console.log('========================================================================\n');
