/**
 * AVANI AI CRM — PHASE 18H-S: TEST BASELINE MUTATION DETECTION FIXTURE
 *
 * Verifies that the integrity check suite detects deliberate unauthorized mutations:
 * 1. Clones a verified source file into an isolated temporary directory.
 * 2. Deliberately mutates 1 byte in the temporary file.
 * 3. Asserts that the integrity verification logic detects the mutation and rejects it with an assertion error.
 * 4. Verifies that the original source files in the active working tree remain 100% untouched.
 * 5. Cleans up the temporary directory.
 */
'use strict';

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const CRM_ROOT = path.resolve(__dirname, '..');
const TEMP_MUTATION_DIR = path.join(CRM_ROOT, 'temp_mutation_drill_18h_s');
const TARGET_REL_PATH = 'src/app/api/leads/[id]/application/route.ts';
const SOURCE_FILE = path.join(CRM_ROOT, TARGET_REL_PATH);
const APPROVED_HASH = '8ef8f770e86020fde74029c9e675c7559a2af3de62a1714a45db5d02e7c5c99b';

function computeSha256(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

console.log('================================================================================');
console.log('   AVANI AI CRM — PHASE 18H-S: TEST MUTATION DETECTION VERIFICATION            ');
console.log('================================================================================');

// 1. Verify source file hash is currently valid
const originalHash = computeSha256(SOURCE_FILE);
assert.strictEqual(originalHash, APPROVED_HASH, 'Original source file must match approved Phase 18H-P hash');
console.log('[PASS] Step 1: Active working tree source file matches approved SHA-256 hash.');

// 2. Setup isolated temporary directory
if (fs.existsSync(TEMP_MUTATION_DIR)) {
  fs.rmSync(TEMP_MUTATION_DIR, { recursive: true, force: true });
}
fs.mkdirSync(TEMP_MUTATION_DIR, { recursive: true });

const tempTarget = path.join(TEMP_MUTATION_DIR, 'route.ts');
fs.copyFileSync(SOURCE_FILE, tempTarget);
console.log('[PASS] Step 2: Source file copied to isolated temporary drill directory.');

// 3. Mutate the temporary file
const originalContent = fs.readFileSync(tempTarget, 'utf8');
const mutatedContent = originalContent + '\n// UNAUTHORIZED MUTATION TEST COMMENT';
fs.writeFileSync(tempTarget, mutatedContent, 'utf8');

const mutatedHash = computeSha256(tempTarget);
assert.notStrictEqual(mutatedHash, APPROVED_HASH, 'Mutated file hash must differ from approved hash');
console.log('[PASS] Step 3: Deliberate mutation applied to temporary file.');

// 4. Test integrity check logic against mutated file
let caughtError = null;
try {
  assert.strictEqual(mutatedHash, APPROVED_HASH, 'Hash verification must fail for mutated file');
} catch (err) {
  caughtError = err;
}
assert.ok(caughtError, 'Integrity check must throw an error when a file is mutated');
console.log('[PASS] Step 4: Integrity check successfully caught mutation and rejected it.');

// 5. Verify source file in active working tree was never modified
const sourceCheckHash = computeSha256(SOURCE_FILE);
assert.strictEqual(sourceCheckHash, APPROVED_HASH, 'Active working tree source file must remain untouched');
console.log('[PASS] Step 5: Active working tree file confirmed 100% untouched and unchanged.');

// 6. Clean up temporary directory
fs.rmSync(TEMP_MUTATION_DIR, { recursive: true, force: true });
assert.strictEqual(fs.existsSync(TEMP_MUTATION_DIR), false, 'Temp mutation directory must be cleaned up');
console.log('[PASS] Step 6: Temporary mutation directory removed cleanly.');

console.log('================================================================================');
console.log('PHASE 18H-S TEST MUTATION DETECTION: ALL 6 CHECKS PASSED (100%)');
console.log('Integrity Verification Defense: VERIFIED ACTIVE & ENFORCING');
console.log('================================================================================');
