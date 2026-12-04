const assert = require('assert');
const path = require('path');

function createTsLoader() {
  const ts = require('typescript');
  const fs = require('fs');

  function resolveTs(modulePath) {
    if (fs.existsSync(modulePath)) return modulePath;
    if (fs.existsSync(modulePath + '.ts')) return modulePath + '.ts';
    if (fs.existsSync(modulePath + '.tsx')) return modulePath + '.tsx';
    return modulePath;
  }

  function load(filePath) {
    const resolved = resolveTs(filePath);
    const content = fs.readFileSync(resolved, 'utf8');
    const compiled = ts.transpileModule(content, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true
      }
    });

    const mod = { exports: {} };
    const dirname = path.dirname(resolved);
    const customRequire = (id) => {
      if (id.startsWith('@/')) {
        const target = path.join(__dirname, '..', 'src', id.slice(2));
        return load(target);
      }
      if (id.startsWith('./') || id.startsWith('../')) {
        const target = path.resolve(dirname, id);
        return load(target);
      }
      return require(id);
    };

    const fn = new Function('require', 'module', 'exports', '__dirname', '__filename', compiled.outputText);
    fn(customRequire, mod, mod.exports, dirname, resolved);
    return mod.exports;
  }

  return { load };
}

const loader = createTsLoader();
const CRM_ROOT = path.resolve(__dirname, '..');
const cacheMod = loader.load(path.join(CRM_ROOT, 'src', 'lib', 'dashboard-cache.ts'));
const { dashboardCache, DashboardMetricsCache } = cacheMod;

console.log('================================================================================');
console.log('   AVANI AI CRM — PHASE 17U: CACHE ISOLATION & RBAC SECURITY TEST SUITE         ');
console.log('================================================================================');

let passedChecks = 0;
let totalChecks = 0;

function runCheck(num, desc, fn) {
  totalChecks++;
  try {
    fn();
    passedChecks++;
    console.log(`[PASS] Check ${String(num).padStart(2, '0')}: ${desc}`);
  } catch (err) {
    console.error(`[FAIL] Check ${String(num).padStart(2, '0')}: ${desc}`);
    console.error(`       Error: ${err.message}`);
    throw err;
  }
}

async function main() {
  dashboardCache.invalidateAll();
  dashboardCache.resetStats();

  // 1. Admin cache key generation
  runCheck(1, 'Admin Cache Key Generation Follows Strict Format', () => {
    const key = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01', { loanCategory: 'Home Loan' });
    assert.strictEqual(key, 'dash:ADMIN:ADV-SACHIN-01:{"loanCategory":"home loan"}');
  });

  // 2. Advisor cache key generation
  runCheck(2, 'Advisor Cache Key Generation Scoped to Advisor Identity', () => {
    const key = DashboardMetricsCache.buildCacheKey('ADVISOR', 'ADV-OPS-02', { loanCategory: 'Home Loan' });
    assert.strictEqual(key, 'dash:ADVISOR:ADV-OPS-02:{"loanCategory":"home loan"}');
  });

  // 3. Telecaller cache key generation
  runCheck(3, 'Telecaller Cache Key Generation Scoped to Telecaller Identity', () => {
    const key = DashboardMetricsCache.buildCacheKey('TELECALLER', 'ADV-TELE-03', { loanCategory: 'Home Loan' });
    assert.strictEqual(key, 'dash:TELECALLER:ADV-TELE-03:{"loanCategory":"home loan"}');
  });

  // 4. Collision Prevention Between Roles with Identical Filters
  runCheck(4, 'Key Collision Prevention Between Admin and Advisor', () => {
    const adminKey = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01', { city: 'Pune' });
    const advisorKey = DashboardMetricsCache.buildCacheKey('ADVISOR', 'ADV-OPS-02', { city: 'Pune' });
    assert.notStrictEqual(adminKey, advisorKey, 'Admin and Advisor keys must never collide');
  });

  // 5. Collision Prevention Between Distinct Staff Members
  runCheck(5, 'Key Collision Prevention Between Two Advisors', () => {
    const adv1Key = DashboardMetricsCache.buildCacheKey('ADVISOR', 'ADV-OPS-01', { city: 'Pune' });
    const adv2Key = DashboardMetricsCache.buildCacheKey('ADVISOR', 'ADV-OPS-02', { city: 'Pune' });
    assert.notStrictEqual(adv1Key, adv2Key, 'Different advisors must have distinct cache keys');
  });

  // 6. Admin Cached Payload Includes Confidential Financial Revenue
  runCheck(6, 'Admin Cache Stores Full Revenue & Commission Metrics', () => {
    const adminKey = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01');
    const adminData = {
      totalLeads: 120,
      revenue: {
        totalDisbursedCommission: 245000,
        expectedPayout: 85000,
        restricted: false
      }
    };
    dashboardCache.set(adminKey, adminData, 'ADMIN', 'ADV-SACHIN-01');

    const retrieved = dashboardCache.get(adminKey, 'ADMIN', 'ADV-SACHIN-01');
    assert.strictEqual(retrieved.revenue.totalDisbursedCommission, 245000);
    assert.strictEqual(retrieved.revenue.restricted, false);
  });

  // 7. Non-Admin Retrieval Guard Strictly Prevents Reading Admin Cache
  runCheck(7, 'Cross-Role Leak Prevention (Advisor Cannot Read Admin Cache Key)', () => {
    const adminKey = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01');
    // Advisor attempts to directly read Admin's cache key
    const leakedData = dashboardCache.get(adminKey, 'ADVISOR', 'ADV-OPS-02');
    assert.strictEqual(leakedData, null, 'Cache must fail closed if requester role does not match entry role');
  });

  // 8. Role-Scoped Invalidation
  runCheck(8, 'Role-Scoped Invalidation Leaves Other Roles Intact', () => {
    const adminKey = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01');
    const advisorKey = DashboardMetricsCache.buildCacheKey('ADVISOR', 'ADV-OPS-02');

    dashboardCache.set(adminKey, { adminVal: 1 }, 'ADMIN', 'ADV-SACHIN-01');
    dashboardCache.set(advisorKey, { advVal: 2 }, 'ADVISOR', 'ADV-OPS-02');

    dashboardCache.invalidateRole('ADVISOR');

    assert.strictEqual(dashboardCache.get(advisorKey, 'ADVISOR', 'ADV-OPS-02'), null, 'Advisor cache must be invalidated');
    assert.ok(dashboardCache.get(adminKey, 'ADMIN', 'ADV-SACHIN-01') !== null, 'Admin cache must remain intact');
  });

  // 9. Filter Parameter Ordering Normalization
  runCheck(9, 'Filter Parameter Ordering Normalization Produces Identical Key', () => {
    const key1 = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01', { city: 'Latur', loanCategory: 'Business Loan' });
    const key2 = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01', { loanCategory: 'Business Loan', city: 'Latur' });
    assert.strictEqual(key1, key2, 'Key generation must be order-invariant for filters');
  });

  // 10. Default / Empty Filter Normalization
  runCheck(10, 'Empty / ALL Filter Normalization Prevents Key Fragmentation', () => {
    const keyWithAll = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01', { city: 'ALL', loanCategory: '' });
    const keyEmpty = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01', {});
    assert.strictEqual(keyWithAll, keyEmpty, 'Empty and ALL filter values must normalize to identical key');
  });

  console.log('================================================================================');
  console.log(`PHASE 17U CACHE ISOLATION SUITE COMPLETE: ${passedChecks}/${totalChecks} CHECKS PASSED (100%)`);
  console.log('================================================================================');
}

main().catch(err => {
  console.error('Phase 17U Cache Isolation Suite Failed:', err);
  process.exit(1);
});
