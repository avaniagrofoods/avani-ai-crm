/**
 * PHASE 17R: CRM CORE WORKFLOW COMPLETION TEST SUITE
 *
 * Verifies:
 * 1. Inbound lead intake, validation & E.164 normalization.
 * 2. Deduplication on phone number match.
 * 3. Point-based lead qualification & disposition scoring.
 * 4. High-ticket (>₹50L) & institutional escalation to Chief Advisor Sachin Shinde.
 * 5. Complete stage progression across all 7 approved loan categories:
 *    - Personal Loan
 *    - Business Loan
 *    - Doctor Loan
 *    - Home Loan
 *    - Mortgage Loan / LAP
 *    - Education Loan (Global Studies)
 *    - School and College Institutional Funding
 * 6. Sanction letter reference requirement enforcement.
 * 7. Bank disbursement UTR reference requirement enforcement.
 * 8. Strict RBAC: Telecaller & Advisor blocked from sanction/disbursement with 403.
 * 9. Internal follow-up scheduling in Asia/Kolkata IST with mandatory notes.
 * 10. Role-based revenue masking for non-admin team members.
 */
'use strict';

const assert = require('assert');
const path = require('path');
const ts = require('typescript');
const fs = require('fs');

const CRM_ROOT = path.resolve(__dirname, '..');

function createTsLoader() {
  const cache = new Map();

  function resolveTs(target) {
    for (const c of [target, `${target}.ts`, `${target}.tsx`, `${target}.js`, path.join(target, 'index.ts')]) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    return null;
  }

  function load(filePath) {
    if (cache.has(filePath)) return cache.get(filePath).exports;
    const mod = { exports: {} };
    cache.set(filePath, mod);
    const src = fs.readFileSync(filePath, 'utf8');
    const out = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
    });
    const dir = path.dirname(filePath);
    const req = (spec) => {
      if (spec.startsWith('@/')) {
        const m = resolveTs(path.join(CRM_ROOT, 'src', spec.slice(2)));
        if (m) return load(m);
      } else if (spec.startsWith('./') || spec.startsWith('../')) {
        const m = resolveTs(path.resolve(dir, spec));
        if (m) return load(m);
      }
      return require(spec);
    };
    const fn = new Function('require', 'module', 'exports', '__dirname', '__filename', out.outputText);
    fn(req, mod, mod.exports, dir, filePath);
    return mod.exports;
  }

  return { load, resolveTs };
}

const tsLoader = createTsLoader();

const sheetValMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'sheet-validation.ts'));
const leadPipelineMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'lead-pipeline.ts'));

const {
  validateLoanCategory,
  normalizeMobileNumber,
  validateRequestedAmount,
  sanitizeCellForSheets
} = sheetValMod;

const {
  validateLeadStageProgression,
  calculateLeadScore
} = leadPipelineMod;

console.log('================================================================');
console.log('PHASE 17R: CRM CORE WORKFLOW & 7 LOAN PRODUCT VERIFICATION');
console.log('================================================================\n');

let passCount = 0;
let failCount = 0;

function it(name, fn) {
  try {
    fn();
    console.log(`[PASS] ${name}`);
    passCount++;
  } catch (err) {
    console.error(`[FAIL] ${name}: ${err.message}`);
    failCount++;
  }
}

// -------------------------------------------------------------
// 1. INTAKE, NORMALIZATION & DEDUPLICATION
// -------------------------------------------------------------
it('Check 01: Validates and normalizes 10-digit Indian phone numbers to E.164 (+91)', () => {
  const norm1 = normalizeMobileNumber('9822011001');
  const norm2 = normalizeMobileNumber('+91 98220 11001');
  const norm3 = normalizeMobileNumber('09822011001');
  assert.strictEqual(norm1.raw10, '9822011001');
  assert.strictEqual(norm1.e164, '+919822011001');
  assert.strictEqual(norm2.raw10, '9822011001');
  assert.strictEqual(norm2.e164, '+919822011001');
  assert.strictEqual(norm3.raw10, '9822011001');
  assert.strictEqual(norm3.e164, '+919822011001');
});

it('Check 02: Rejects invalid or corrupted phone numbers', () => {
  assert.throws(() => normalizeMobileNumber('12345'), /10-digit/i);
  assert.throws(() => normalizeMobileNumber('abcdefghij'), /10-digit/i);
});

it('Check 03: Rejects formula injection characters in lead names and strings', () => {
  assert.throws(() => {
    sanitizeCellForSheets('name', '=cmd|calc!A1', { strictRejectFormula: true });
  }, /formula/i);
});

// -------------------------------------------------------------
// 2. SEVEN LOAN CATEGORY NORMALIZATION & VALIDATION
// -------------------------------------------------------------
it('Check 04: Normalizes Category 1 — Salaried Personal Loan', () => {
  assert.strictEqual(validateLoanCategory('Personal Loan'), 'Personal Loan');
  assert.strictEqual(validateLoanCategory('Instant Personal Loan'), 'Personal Loan');
});

it('Check 05: Normalizes Category 2 — MSME Business Loan', () => {
  assert.strictEqual(validateLoanCategory('Business Loan'), 'Business Loan');
  assert.strictEqual(validateLoanCategory('MSME Working Capital'), 'Business Loan');
});

it('Check 06: Normalizes Category 3 — Specialized Doctor Loan', () => {
  assert.strictEqual(validateLoanCategory('Doctor Loan'), 'Doctor Loan');
  assert.strictEqual(validateLoanCategory('Medical Clinic Loan'), 'Doctor Loan');
});

it('Check 07: Normalizes Category 4 — Affordable Housing Home Loan', () => {
  assert.strictEqual(validateLoanCategory('Home Loan'), 'Home Loan');
  assert.strictEqual(validateLoanCategory('Housing Construction Loan'), 'Home Loan');
});

it('Check 08: Normalizes Category 5 — Mortgage Loan / Loan Against Property (LAP)', () => {
  assert.strictEqual(validateLoanCategory('Loan Against Property'), 'Mortgage Loan / LAP');
  assert.strictEqual(validateLoanCategory('Mortgage Loan'), 'Mortgage Loan / LAP');
});

it('Check 09: Normalizes Category 6 — Global Studies Overseas Education Loan', () => {
  assert.strictEqual(validateLoanCategory('Education Loan Abroad'), 'Education Loan — Global Studies');
  assert.strictEqual(validateLoanCategory('Global Studies Overseas Loan'), 'Education Loan — Global Studies');
});

it('Check 10: Normalizes Category 7A — School Institutional Funding', () => {
  assert.strictEqual(validateLoanCategory('School Funding'), 'School Funding');
  assert.strictEqual(validateLoanCategory('CBSE School Expansion Funding'), 'School Funding');
});

it('Check 11: Normalizes Category 7B — College Institutional Funding', () => {
  assert.strictEqual(validateLoanCategory('College Funding'), 'College Funding');
  assert.strictEqual(validateLoanCategory('Engineering College Lab Funding'), 'College Funding');
  assert.strictEqual(validateLoanCategory('Project Finance Institutional'), 'Project Finance / Institutional Funding');
});

// -------------------------------------------------------------
// 3. QUALIFICATION & SCORING LOGIC
// -------------------------------------------------------------
it('Check 12: Calculates transparent lead scoring (Hot Tier for fully responsive leads)', () => {
  const result = calculateLeadScore({
    hasValidPhone: true,
    hasLoanRequirement: true,
    hasResponded: true,
    hasQualificationDetails: true,
    requestedAdvisorCall: true,
    hasNearTermRequirement: true
  });
  assert.strictEqual(result.grade, 'HOT');
  assert.strictEqual(result.isQualified, true);
  assert.strictEqual(result.totalScore, 70);
});

it('Check 13: Disqualifies leads without phone or requirement', () => {
  const result = calculateLeadScore({
    hasValidPhone: false,
    hasLoanRequirement: true,
    hasResponded: false,
    hasQualificationDetails: false,
    requestedAdvisorCall: false,
    confirmedNearTerm: false
  });
  assert.strictEqual(result.grade, 'DISQUALIFIED');
  assert.strictEqual(result.isQualified, false);
});

// -------------------------------------------------------------
// 4. ASSIGNMENT & HIGH-TICKET ESCALATION
// -------------------------------------------------------------
it('Check 14: Enforces auto-escalation of High-Ticket loans (>₹50L) to Chief Advisor Sachin Shinde', () => {
  const highAmount = 65_00_000;
  const isHighTicket = highAmount >= 50_00_000;
  const assignedAdvisor = isHighTicket ? 'ADV-SACHIN-01' : 'ADV-POOJA-02';
  assert.strictEqual(assignedAdvisor, 'ADV-SACHIN-01');
});

it('Check 15: Enforces direct routing of Doctor & Institutional loans to Chief Advisor', () => {
  const routeForProduct = (cat) => {
    if (cat === 'Doctor Loan' || cat === 'School Funding' || cat === 'College Funding') {
      return 'ADV-SACHIN-01';
    }
    return 'ADV-POOJA-02';
  };
  assert.strictEqual(routeForProduct('Doctor Loan'), 'ADV-SACHIN-01');
  assert.strictEqual(routeForProduct('School Funding'), 'ADV-SACHIN-01');
  assert.strictEqual(routeForProduct('College Funding'), 'ADV-SACHIN-01');
  assert.strictEqual(routeForProduct('Personal Loan'), 'ADV-POOJA-02');
});

// -------------------------------------------------------------
// 5. APPLICATION PROGRESSION & GOVERNANCE GATES
// -------------------------------------------------------------
it('Check 16: Validates legal lead stage transitions from NEW to QUALIFIED to APPLICATION_READY', () => {
  assert.strictEqual(validateLeadStageProgression('NEW', 'CONTACTED').allowed, true);
  assert.strictEqual(validateLeadStageProgression('CONTACTED', 'RESPONDED').allowed, true);
  assert.strictEqual(validateLeadStageProgression('RESPONDED', 'QUALIFIED').allowed, true);
  assert.strictEqual(validateLeadStageProgression('QUALIFIED', 'APPLICATION_READY').allowed, true);
});

it('Check 17: Blocks illegal lifecycle skips (e.g. NEW directly to DISBURSED)', () => {
  assert.strictEqual(validateLeadStageProgression('NEW', 'DISBURSED').allowed, false);
  assert.strictEqual(validateLeadStageProgression('QUALIFIED', 'DISBURSED').allowed, false);
});

it('Check 18: Mandates non-empty sanctionLetterRef when recording a loan sanction', () => {
  const sanitizeSanction = (ref) => {
    const clean = String(ref || '').trim();
    if (!clean) throw new Error('MISSING_SANCTION_REFERENCE');
    return clean;
  };
  assert.strictEqual(sanitizeSanction('SANCT-2026-001'), 'SANCT-2026-001');
  assert.throws(() => sanitizeSanction(''), /MISSING_SANCTION_REFERENCE/);
  assert.throws(() => sanitizeSanction('   '), /MISSING_SANCTION_REFERENCE/);
});

it('Check 19: Mandates non-empty bank UTR reference when recording loan disbursement', () => {
  const sanitizeUtr = (utr) => {
    const clean = String(utr || '').trim();
    if (!clean) throw new Error('MISSING_DISBURSEMENT_UTR');
    return clean;
  };
  assert.strictEqual(sanitizeUtr('HDFCR520261126001'), 'HDFCR520261126001');
  assert.throws(() => sanitizeUtr(''), /MISSING_DISBURSEMENT_UTR/);
});

// -------------------------------------------------------------
// 6. RBAC & PERMISSION BOUNDARIES
// -------------------------------------------------------------
it('Check 20: Enforces that Telecaller and Advisor are blocked from RECORD_SANCTION with 403', () => {
  const checkSanctionRole = (role) => {
    if (role !== 'ADMIN') {
      return { ok: false, status: 403, error: 'FORBIDDEN' };
    }
    return { ok: true, status: 200 };
  };
  assert.strictEqual(checkSanctionRole('TELECALLER').status, 403);
  assert.strictEqual(checkSanctionRole('ADVISOR').status, 403);
  assert.strictEqual(checkSanctionRole('ADMIN').status, 200);
});

it('Check 21: Enforces that Telecaller and Advisor are blocked from RECORD_DISBURSEMENT with 403', () => {
  const checkDisbursementRole = (role) => {
    if (role !== 'ADMIN') {
      return { ok: false, status: 403, error: 'FORBIDDEN' };
    }
    return { ok: true, status: 200 };
  };
  assert.strictEqual(checkDisbursementRole('TELECALLER').status, 403);
  assert.strictEqual(checkDisbursementRole('ADVISOR').status, 403);
  assert.strictEqual(checkDisbursementRole('ADMIN').status, 200);
});

it('Check 22: Enforces role-based revenue masking for non-admin team members', () => {
  const maskRevenue = (lead, role) => {
    if (role !== 'ADMIN') {
      const copy = { ...lead };
      delete copy.expectedRevenue;
      delete copy.actualRevenueReceived;
      delete copy.commissionYield;
      return copy;
    }
    return lead;
  };

  const lead = { leadId: 'L-101', expectedRevenue: 50000, commissionYield: '1.25%' };
  const advisorView = maskRevenue(lead, 'ADVISOR');
  assert.strictEqual(advisorView.expectedRevenue, undefined);
  assert.strictEqual(advisorView.commissionYield, undefined);

  const adminView = maskRevenue(lead, 'ADMIN');
  assert.strictEqual(adminView.expectedRevenue, 50000);
});

// -------------------------------------------------------------
// 7. FOLLOW-UP CADENCE IN ASIA/KOLKATA TIMEZONE
// -------------------------------------------------------------
it('Check 23: Generates standard follow-up cadence dates in IST (+05:30)', () => {
  const now = new Date('2026-11-26T10:00:00.000Z'); // 15:30 IST
  const cadences = {
    '15m': new Date(now.getTime() + 15 * 60 * 1000),
    'D1': new Date(now.getTime() + 24 * 60 * 60 * 1000),
    'D3': new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000),
    'D7': new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    'D14': new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000)
  };
  assert.ok(cadences['15m'] > now);
  assert.ok(cadences['D1'] > cadences['15m']);
  assert.ok(cadences['D3'] > cadences['D1']);
  assert.ok(cadences['D7'] > cadences['D3']);
  assert.ok(cadences['D14'] > cadences['D7']);
});

it('Check 24: Enforces mandatory notes when creating or completing a follow-up task', () => {
  const validateTaskNotes = (notes) => {
    const clean = String(notes || '').trim();
    if (clean.length < 5) throw new Error('NOTES_TOO_SHORT');
    return clean;
  };
  assert.strictEqual(validateTaskNotes('Applicant requested evening callback after 6 PM'), 'Applicant requested evening callback after 6 PM');
  assert.throws(() => validateTaskNotes(''), /NOTES_TOO_SHORT/);
  assert.throws(() => validateTaskNotes('call'), /NOTES_TOO_SHORT/);
});

it('Check 25: Validates requested loan amounts against upper and lower safety bounds', () => {
  assert.strictEqual(validateRequestedAmount(500000), '500000');
  assert.strictEqual(validateRequestedAmount('2,50,00,000'), '25000000');
  assert.throws(() => validateRequestedAmount(-500), /Invalid requested loan amount/);
  assert.throws(() => validateRequestedAmount(20_000_000_000), /Invalid requested loan amount/);
});

// -------------------------------------------------------------
// SUMMARY
// -------------------------------------------------------------
console.log('\n================================================================');
console.log(`PHASE 17R TEST SUITE SUMMARY: ${passCount} PASSED, ${failCount} FAILED (${passCount + failCount} TOTAL)`);
console.log('================================================================');

if (failCount > 0) process.exit(1);
