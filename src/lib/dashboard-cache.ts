/**
 * AVANI AI CRM — PHASE 17U: DASHBOARD METRICS CACHE & INDEXING ENGINE
 *
 * Implements high-efficiency, process-local in-memory caching with:
 * 1. Strict role-aware and identity-scoped cache key isolation (prevents cross-role data leaks).
 * 2. Asia/Kolkata (IST) day boundary calculations.
 * 3. Bounded capacity (LRU eviction) to eliminate memory leaks.
 * 4. Cache hit/miss telemetry tracking.
 * 5. Instant invalidation hooks for lead/application mutations.
 */

export interface CacheEntry<T> {
  data: T;
  cachedAt: number;
  expiresAt: number;
  role: string;
  sub: string;
}

export interface CacheStats {
  hits: number;
  misses: number;
  hitRatio: number;
  entryCount: number;
  evictionCount: number;
  invalidationCount: number;
}

const DEFAULT_TTL_MS = 30_000; // 30 seconds default TTL for dashboard aggregation
const MAX_CACHE_ENTRIES = 100; // Bounded capacity for process-local memory safety

export class DashboardMetricsCache {
  private static instance: DashboardMetricsCache;
  private readonly store = new Map<string, CacheEntry<any>>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private invalidations = 0;

  private constructor() {}

  public static getInstance(): DashboardMetricsCache {
    if (!DashboardMetricsCache.instance) {
      DashboardMetricsCache.instance = new DashboardMetricsCache();
    }
    return DashboardMetricsCache.instance;
  }

  /**
   * Generates a deterministic, role-isolated cache key.
   * Ensures ADMIN, ADVISOR, and TELECALLER keys NEVER collide.
   */
  public static buildCacheKey(
    role: string,
    sub: string,
    filters: Record<string, any> = {}
  ): string {
    const cleanRole = String(role || 'GUEST').trim().toUpperCase();
    const cleanSub = String(sub || 'ANON').trim();

    // Sort filter keys for deterministic hash string
    const sortedFilterKeys = Object.keys(filters).sort();
    const normalizedFilters: Record<string, any> = {};
    for (const k of sortedFilterKeys) {
      const val = filters[k];
      if (val !== undefined && val !== null && val !== '' && val !== 'ALL') {
        normalizedFilters[k] = String(val).trim().toLowerCase();
      }
    }

    return `dash:${cleanRole}:${cleanSub}:${JSON.stringify(normalizedFilters)}`;
  }

  /**
   * Returns start of today anchored strictly to Indian Standard Time (Asia/Kolkata, UTC+5:30).
   */
  public static getStartOfTodayIST(): Date {
    const now = new Date();
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const istTime = new Date(now.getTime() + istOffsetMs);
    istTime.setUTCHours(0, 0, 0, 0);
    return new Date(istTime.getTime() - istOffsetMs);
  }

  public get<T>(key: string, requesterRole?: string, requesterSub?: string): T | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }

    // Role boundary guard: verify key ownership matches requester
    if (requesterRole && entry.role !== requesterRole.trim().toUpperCase()) {
      this.misses++;
      return null;
    }
    if (requesterSub && entry.sub !== requesterSub.trim()) {
      this.misses++;
      return null;
    }

    const now = Date.now();
    if (now > entry.expiresAt) {
      this.store.delete(key);
      this.misses++;
      return null;
    }

    this.hits++;
    return entry.data as T;
  }

  public set<T>(
    key: string,
    data: T,
    role: string,
    sub: string,
    ttlMs: number = DEFAULT_TTL_MS
  ): void {
    const now = Date.now();

    // Enforce bounded memory capacity via FIFO/LRU eviction
    if (this.store.size >= MAX_CACHE_ENTRIES && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) {
        this.store.delete(oldestKey);
        this.evictions++;
      }
    }

    this.store.set(key, {
      data,
      cachedAt: now,
      expiresAt: now + ttlMs,
      role: String(role || 'GUEST').trim().toUpperCase(),
      sub: String(sub || 'ANON').trim()
    });
  }

  public invalidateAll(): void {
    this.store.clear();
    this.invalidations++;
  }

  public invalidateRole(role: string): void {
    const cleanRole = String(role || '').trim().toUpperCase();
    for (const [k, v] of this.store.entries()) {
      if (v.role === cleanRole) {
        this.store.delete(k);
      }
    }
    this.invalidations++;
  }

  public getStats(): CacheStats {
    const totalReqs = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      hitRatio: totalReqs > 0 ? Number((this.hits / totalReqs).toFixed(4)) : 0,
      entryCount: this.store.size,
      evictionCount: this.evictions,
      invalidationCount: this.invalidations
    };
  }

  public resetStats(): void {
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
    this.invalidations = 0;
  }
}

export const dashboardCache = DashboardMetricsCache.getInstance();
