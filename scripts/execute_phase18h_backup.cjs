const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CRM_ROOT = path.resolve(__dirname, '..');
const PREV_BACKUP_DIR = path.join(CRM_ROOT, 'backups', 'phase18g_recovery_backup');
const BACKUP_DIR = path.join(CRM_ROOT, 'backups', 'phase18h_recovery_backup');

const FILES_TO_BACKUP = [
  'src/app/api/dashboard/metrics/route.ts',
  'src/app/api/leads/[id]/application/route.ts',
  'src/app/campaigns/page.tsx',
  'src/app/leads/page.tsx',
  'src/app/page.tsx',
  'src/components/layout/sidebar.tsx',
  'src/lib/ai-agent-compliance.ts',
  'src/lib/ai-agent.ts',
  'src/lib/chatmitra.ts',
  'src/lib/dashboard-cache.ts',
  'src/lib/google-sheets/customer-repository.ts',
  'src/lib/webhooks.ts'
];

function computeSha256(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

console.log('========================================================================');
console.log('   AVANI AI CRM — PHASE 18H ISOLATED PRE-EXECUTION RECOVERY BACKUP      ');
console.log('========================================================================');

// Verify previous Phase 18G manifest
const prevManifestPath = path.join(PREV_BACKUP_DIR, 'recovery_manifest.json');
if (fs.existsSync(prevManifestPath)) {
  const prevManifest = JSON.parse(fs.readFileSync(prevManifestPath, 'utf8'));
  console.log('[VERIFY] Checking against Phase 18G baseline manifest:');
  let matchCount = 0;
  for (const relPath of FILES_TO_BACKUP) {
    const fullSrc = path.join(CRM_ROOT, relPath);
    const currentSha = computeSha256(fullSrc);
    const prevSha = prevManifest.files[relPath]?.sha256;
    if (currentSha === prevSha) {
      matchCount++;
    } else {
      console.warn(`[WARN] SHA mismatch for ${relPath}: current=${currentSha}, prev=${prevSha}`);
    }
  }
  console.log(`[VERIFY] ${matchCount}/${FILES_TO_BACKUP.length} files match Phase 18G manifest exactly.`);
}

if (fs.existsSync(BACKUP_DIR)) {
  fs.rmSync(BACKUP_DIR, { recursive: true, force: true });
}
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const manifest = {
  project: 'AVANI AI CRM',
  phase: '18H',
  timestamp: new Date().toISOString(),
  gitBranch: 'release/apr009-crm-hardening',
  gitBaselineCommit: '31142197a95cdaf99e03520ba582a9db9e34241a',
  totalFiles: FILES_TO_BACKUP.length,
  files: {}
};

for (const relPath of FILES_TO_BACKUP) {
  const fullSrc = path.join(CRM_ROOT, relPath);
  if (!fs.existsSync(fullSrc)) {
    console.error(`[ERROR] Missing source file: ${relPath}`);
    process.exit(1);
  }

  const sha256 = computeSha256(fullSrc);
  const destRel = relPath.replace(/\//g, '_');
  const fullDest = path.join(BACKUP_DIR, destRel);
  fs.copyFileSync(fullSrc, fullDest);

  manifest.files[relPath] = {
    backupFile: destRel,
    sha256: sha256,
    sizeBytes: fs.statSync(fullSrc).size
  };

  console.log(`[BACKUP] ${relPath} -> ${destRel} (SHA-256: ${sha256.substring(0, 16)}...)`);
}

const manifestPath = path.join(BACKUP_DIR, 'recovery_manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

console.log('------------------------------------------------------------------------');
console.log(`[SUCCESS] Backup complete. Manifest written to:`);
console.log(`          ${manifestPath}`);
console.log('========================================================================');
