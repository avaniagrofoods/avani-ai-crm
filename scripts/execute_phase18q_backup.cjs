const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CRM_ROOT = path.resolve(__dirname, '..');
const BACKUP_DIR = path.join(CRM_ROOT, 'backups', 'phase18q_preflight_backup');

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
  'src/lib/webhooks.ts',
  'next.config.ts'
];

function computeSha256(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

console.log('========================================================================');
console.log('   AVANI AI CRM — PHASE 18Q PREFLIGHT RECOVERY BACKUP CREATION         ');
console.log('========================================================================\n');

if (fs.existsSync(BACKUP_DIR)) {
  fs.rmSync(BACKUP_DIR, { recursive: true, force: true });
}
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const manifest = {
  project: 'AVANI AI CRM',
  phase: '18Q',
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

  console.log(`[BACKUP] ${relPath} -> ${destRel}`);
  console.log(`         SHA-256: ${sha256.substring(0, 24)}... (${manifest.files[relPath].sizeBytes} bytes)`);
}

const manifestPath = path.join(BACKUP_DIR, 'recovery_manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

console.log('\n------------------------------------------------------------------------');
console.log(`[SUCCESS] Phase 18Q Backup complete. Total files: ${FILES_TO_BACKUP.length}`);
console.log(`          Manifest: ${manifestPath}`);
console.log('========================================================================');
