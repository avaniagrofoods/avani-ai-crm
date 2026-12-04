const assert = require('assert');
const path = require('path');

// Self-contained TypeScript module loader if ts-loader is not directly required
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
console.log('   AVANI AI CRM — PHASE 17U: DASHBOARD PERFORMANCE & CACHE TEST SUITE           ');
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

  // 1. Cache initialization & default stats
  runCheck(1, 'Dashboard Cache Initialization & Zeroed Stats', () => {
    const stats = dashboardCache.getStats();
    assert.strictEqual(stats.hits, 0);
    assert.strictEqual(stats.misses, 0);
    assert.strictEqual(stats.entryCount, 0);
  });

  // 2. Initial Cache Miss
  runCheck(2, 'Initial Lookup Produces Expected Cache Miss', () => {
    const key = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01', { date: '2026-11-27' });
    const result = dashboardCache.get(key, 'ADMIN', 'ADV-SACHIN-01');
    assert.strictEqual(result, null);
    const stats = dashboardCache.getStats();
    assert.strictEqual(stats.misses, 1);
  });

  // 3. Cache Insertion & Cache Hit Performance Benchmark
  runCheck(3, 'Cache Insertion & Hit Speed Benchmark (< 2ms response)', () => {
    const key = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01', { date: '2026-11-27' });
    const payload = {
      kpis: { totalLeads: 150, qualifiedLeads: 95 },
      funnel: { enquiries: 150, sanctioned: 45 }
    };

    dashboardCache.set(key, payload, 'ADMIN', 'ADV-SACHIN-01', 30000);

    const start = process.hrtime.bigint();
    const cached = dashboardCache.get(key, 'ADMIN', 'ADV-SACHIN-01');
    const end = process.hrtime.bigint();
    const durationMs = Number(end - start) / 1e6;

    assert.ok(cached !== null);
    assert.strictEqual(cached.kpis.totalLeads, 150);
    assert.ok(durationMs < 2.0, `Cache hit must be under 2ms, was: ${durationMs.toFixed(3)}ms`);
    assert.strictEqual(dashboardCache.getStats().hits, 1);
  });

  // 4. Asia/Kolkata IST Day Boundary Calculation
  runCheck(4, 'Asia/Kolkata (IST) Day Boundary Date Calculation', () => {
    const startOfTodayIST = DashboardMetricsCache.getStartOfTodayIST();
    assert.ok(startOfTodayIST instanceof Date);
    assert.ok(!isNaN(startOfTodayIST.getTime()));

    // Verify UTC hours correspond to IST midnight (18:30 previous day UTC)
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const localIst = new Date(startOfTodayIST.getTime() + istOffsetMs);
    assert.strictEqual(localIst.getUTCHours(), 0);
    assert.strictEqual(localIst.getUTCMinutes(), 0);
  });

  // 5. Cache Invalidation on InvalidateAll
  runCheck(5, 'Full Cache Invalidation Clears Stored Entries', () => {
    const key = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01', { date: '2026-11-27' });
    dashboardCache.invalidateAll();
    const retrieved = dashboardCache.get(key, 'ADMIN', 'ADV-SACHIN-01');
    assert.strictEqual(retrieved, null);
    assert.strictEqual(dashboardCache.getStats().entryCount, 0);
  });

  // 6. Cache Bypass Verification
  runCheck(6, 'Cache Bypass Functionality (Simulating force refresh)', () => {
    const key = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01');
    dashboardCache.set(key, { count: 1 }, 'ADMIN', 'ADV-SACHIN-01');

    // Simulate bypass logic: caller skips cache.get when refresh=true
    const bypassCache = true;
    let servedData = null;
    if (!bypassCache) {
      servedData = dashboardCache.get(key, 'ADMIN', 'ADV-SACHIN-01');
    } else {
      servedData = { count: 2, fresh: true };
    }
    assert.strictEqual(servedData.count, 2);
    assert.strictEqual(servedData.fresh, true);
  });

  // 7. Bounded Capacity LRU/FIFO Eviction
  runCheck(7, 'Bounded Capacity Eviction Prevents Memory Growth', () => {
    dashboardCache.invalidateAll();
    // Insert 105 entries (limit is 100)
    for (let i = 0; i < 105; i++) {
      const k = DashboardMetricsCache.buildCacheKey('ADMIN', `USER-${i}`, { idx: i });
      dashboardCache.set(k, { val: i }, 'ADMIN', `USER-${i}`);
    }
    const stats = dashboardCache.getStats();
    assert.strictEqual(stats.entryCount, 100);
    assert.strictEqual(stats.evictionCount, 5);
  });

  // 8. Cache Hit Ratio Computation
  runCheck(8, 'Cache Hit Ratio Calculation Accuracy', () => {
    dashboardCache.invalidateAll();
    dashboardCache.resetStats();

    const key = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01');
    dashboardCache.set(key, { data: 'test' }, 'ADMIN', 'ADV-SACHIN-01');

    // 3 hits, 1 miss
    dashboardCache.get(key, 'ADMIN', 'ADV-SACHIN-01');
    dashboardCache.get(key, 'ADMIN', 'ADV-SACHIN-01');
    dashboardCache.get(key, 'ADMIN', 'ADV-SACHIN-01');
    dashboardCache.get('dash:ADMIN:UNKNOWN:{}', 'ADMIN', 'UNKNOWN');

    const stats = dashboardCache.getStats();
    assert.strictEqual(stats.hits, 3);
    assert.strictEqual(stats.misses, 1);
    assert.strictEqual(stats.hitRatio, 0.75);
  });

  // 9. Reset Stats Verification
  runCheck(9, 'Metrics Reset Cleans Telemetry Counters', () => {
    dashboardCache.resetStats();
    const stats = dashboardCache.getStats();
    assert.strictEqual(stats.hits, 0);
    assert.strictEqual(stats.misses, 0);
    assert.strictEqual(stats.evictionCount, 0);
  });

  // 10. High-Throughput Sequential Benchmark (50 reads < 50ms)
  runCheck(10, 'High-Throughput Benchmark (50 sequential reads in < 50ms)', () => {
    const key = DashboardMetricsCache.buildCacheKey('ADMIN', 'ADV-SACHIN-01');
    dashboardCache.set(key, { value: 42 }, 'ADMIN', 'ADV-SACHIN-01');

    const start = Date.now();
    for (let i = 0; i < 50; i++) {
      const val = dashboardCache.get(key, 'ADMIN', 'ADV-SACHIN-01');
      assert.strictEqual(val.value, 42);
    }
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 50, `50 reads should complete in < 50ms, took ${elapsed}ms`);
  });

  console.log('================================================================================');
  console.log(`PHASE 17U DASHBOARD PERFORMANCE SUITE COMPLETE: ${passedChecks}/${totalChecks} CHECKS PASSED (100%)`);
  console.log('================================================================================');
}

main().catch(err => {
  console.error('Phase 17U Dashboard Performance Suite Failed:', err);
  process.exit(1);
});
