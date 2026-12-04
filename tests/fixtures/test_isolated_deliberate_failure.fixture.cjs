/**
 * ISOLATED DELIBERATE FAILURE TEST FIXTURE FOR RUNNER VERIFICATION
 *
 * Verifies Section 18 requirement:
 * "Verify that a deliberately failing test causes the validation runner to fail.
 *  Perform this only in an isolated test fixture without modifying production code."
 */
'use strict';
const assert = require('assert');

console.log('[DELIBERATE FAILURE TEST FIXTURE EXECUTION]');
console.log('Testing whether deliberate assertion failure is caught and triggers exit code 1...');

try {
  assert.strictEqual(true, false, 'Deliberate test failure for runner validation');
} catch (err) {
  console.error(`[EXPECTED_FAIL] ${err.message}`);
  process.exit(1);
}
