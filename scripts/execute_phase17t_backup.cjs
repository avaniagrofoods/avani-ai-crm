const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const BACKUP_DIR = path.join(ROOT_DIR, 'backups', 'phase17t_recovery_backup');

const MODIFIED_FILES = [
  'src/app/api/leads/[id]/application/route.ts',
  'src/app/campaigns/page.tsx',
  'src/app/leads/page.tsx',
  'src/app/page.tsx',
  'src/components/layout/sidebar.tsx',
  'src/lib/chatmitra.ts',
  'src/lib/ai-agent.ts',
  'src/lib/ai-agent-compliance.ts',
  'src/lib/google-sheets/customer-repository.ts'
];

function computeSha256(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

console.log('Starting Phase 17T recovery backup...');

if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

const fileManifests = [];
let allVerified = true;

for (const rel of MODIFIED_FILES) {
  const srcPath = path.join(ROOT_DIR, rel);
  const destPath = path.join(BACKUP_DIR, rel);
  const destDir = path.dirname(destPath);

  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }

  if (!fs.existsSync(srcPath)) {
    console.error(`ERROR: Source file does not exist: ${srcPath}`);
    allVerified = false;
    continue;
  }

  fs.copyFileSync(srcPath, destPath);

  const srcSha = computeSha256(srcPath);
  const destSha = computeSha256(destPath);
  const sizeBytes = fs.statSync(srcPath).size;
  const verifiedMatch = srcSha === destSha;

  if (!verifiedMatch) allVerified = false;

  fileManifests.push({
    relativePath: rel,
    sizeBytes,
    sha256: srcSha,
    backupSha256: destSha,
    verifiedMatch
  });

  console.log(`[BACKED UP] ${rel} (${sizeBytes} bytes) - Hash: ${srcSha.slice(0, 12)}... Match: ${verifiedMatch}`);
}

const manifest = {
  timestamp: new Date().toISOString(),
  phase: '17T',
  gitBaselineCommit: '3114219',
  branch: 'release/apr009-crm-hardening',
  backupLocation: BACKUP_DIR,
  files: fileManifests,
  allVerified
};

const manifestPath = path.join(BACKUP_DIR, 'recovery_manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

console.log(`Phase 17T backup complete. Manifest saved at ${manifestPath}. All verified: ${allVerified}`);
process.exit(allVerified ? 0 : 1);
