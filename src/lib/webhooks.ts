/**
 * APR-016 SECTION 7 — SIMPLIFIED LOGICAL MODULE: `webhooks`
 *
 * Unified incoming webhook signature verification, replay/timestamp protection,
 * and idempotent event deduplication for Meta (Facebook/Instagram/WhatsApp),
 * ChatMitra, and Zapier webhooks.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { verifyChatMitraSignature } from './chatmitra';

export type SupportedWebhookProvider = 'META' | 'WHATSAPP' | 'CHATMITRA' | 'ZAPIER';

export interface WebhookSignatureVerificationResult {
  valid: boolean;
  provider: SupportedWebhookProvider;
  status: number;
  errorCode?: string;
}

function timingSafeHexCompare(expectedHex: string, providedHex: string): boolean {
  if (!/^[a-fA-F0-9]{64}$/.test(expectedHex) || !/^[a-fA-F0-9]{64}$/.test(providedHex)) {
    return false;
  }
  const a = Buffer.from(expectedHex.toLowerCase(), 'hex');
  const b = Buffer.from(providedHex.toLowerCase(), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verifies HMAC-SHA256 signature for any supported incoming webhook provider.
 */
export function verifyIncomingWebhookSignature(params: {
  provider: SupportedWebhookProvider;
  rawBody: string;
  signatureHeader?: string | null;
  secret?: string | null;
  timestampSec?: number;
  maxSkewSeconds?: number;
}): WebhookSignatureVerificationResult {
  const secret = String(params.secret || '').trim();
  const sigHeader = String(params.signatureHeader || '').trim();

  if (!secret) {
    return { valid: false, provider: params.provider, status: 401, errorCode: 'WEBHOOK_SECRET_UNCONFIGURED' };
  }
  if (!sigHeader) {
    return { valid: false, provider: params.provider, status: 401, errorCode: 'MISSING_WEBHOOK_SIGNATURE' };
  }

  if (typeof params.timestampSec === 'number' && Number.isFinite(params.timestampSec)) {
    const maxSkew = params.maxSkewSeconds ?? 300;
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - params.timestampSec) > maxSkew) {
      return { valid: false, provider: params.provider, status: 401, errorCode: 'WEBHOOK_TIMESTAMP_EXPIRED' };
    }
  }

  if (params.provider === 'CHATMITRA') {
    const ok = verifyChatMitraSignature(params.rawBody, sigHeader, secret);
    return ok
      ? { valid: true, provider: 'CHATMITRA', status: 200 }
      : { valid: false, provider: 'CHATMITRA', status: 401, errorCode: 'INVALID_CHATMITRA_SIGNATURE' };
  }

  const cleanHex = sigHeader.replace(/^sha256=/i, '').trim();
  const expectedHex = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('hex');
  const matched = timingSafeHexCompare(expectedHex, cleanHex);

  return matched
    ? { valid: true, provider: params.provider, status: 200 }
    : { valid: false, provider: params.provider, status: 401, errorCode: `INVALID_${params.provider}_SIGNATURE` };
}

/**
 * Enhanced in-memory + Google Sheets WEBHOOK_EVENTS deduplication helper with bounded capacity & TTL.
 */
export interface WebhookEventRecord {
  eventId: string;
  recordedAt: number;
  status: 'RECEIVED' | 'PROCESSED' | 'DUPLICATE' | 'FAILED';
}

export interface WebhookDeduplicationStats {
  totalTracked: number;
  duplicateCount: number;
  evictionCount: number;
}

const MAX_DEDUPE_ENTRIES = 5000;
const DEDUPE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export class WebhookDeduplicationRegistry {
  private readonly events = new Map<string, WebhookEventRecord>();
  private duplicateCount = 0;
  private evictionCount = 0;
  private readonly persistenceFilePath?: string;

  constructor(options?: { persistenceFilePath?: string; autoLoad?: boolean }) {
    if (options?.persistenceFilePath) {
      this.persistenceFilePath = options.persistenceFilePath;
      if (options.autoLoad !== false) {
        this.loadFromDisk();
      }
    }
  }

  public getPersistencePath(): string | undefined {
    return this.persistenceFilePath;
  }

  public loadFromDisk(customPath?: string): number {
    const targetPath = customPath || this.persistenceFilePath;
    if (!targetPath || !fs.existsSync(targetPath)) return 0;
    try {
      const raw = fs.readFileSync(targetPath, 'utf8');
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        const now = Date.now();
        let loaded = 0;
        for (const item of data) {
          if (item && item.eventId && item.recordedAt) {
            if (now - item.recordedAt < DEDUPE_TTL_MS) {
              this.events.set(item.eventId, item);
              loaded++;
            }
          }
        }
        return loaded;
      }
    } catch {
      // In case of corrupt or unreadable file, fail safe
    }
    return 0;
  }

  private lastPersistTime?: number;

  public getLastPersistTime(): number | undefined {
    return this.lastPersistTime;
  }

  public persistToDisk(customPath?: string): boolean {
    const targetPath = customPath || this.persistenceFilePath;
    if (!targetPath) return false;
    try {
      const dir = path.dirname(targetPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const serializable = Array.from(this.events.values());
      const tempPath = `${targetPath}.tmp.${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      fs.writeFileSync(tempPath, JSON.stringify(serializable, null, 2), 'utf8');
      fs.renameSync(tempPath, targetPath);
      this.lastPersistTime = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  public isDuplicateOrRecord(
    eventId: string,
    initialStatus: 'RECEIVED' | 'PROCESSED' = 'RECEIVED'
  ): { duplicate: boolean; eventId: string } {
    const normalized = String(eventId || '').trim();
    if (!normalized) {
      throw new Error('WEBHOOK_EVENT_ID_REQUIRED');
    }

    const now = Date.now();
    const existing = this.events.get(normalized);

    if (existing) {
      // Check if entry is still within TTL
      if (now - existing.recordedAt < DEDUPE_TTL_MS) {
        this.duplicateCount++;
        return { duplicate: true, eventId: normalized };
      }
      // Expired, replace
      this.events.delete(normalized);
    }

    // Capacity bound check: LRU/FIFO eviction
    if (this.events.size >= MAX_DEDUPE_ENTRIES) {
      const oldestKey = this.events.keys().next().value;
      if (oldestKey) {
        this.events.delete(oldestKey);
        this.evictionCount++;
      }
    }

    this.events.set(normalized, {
      eventId: normalized,
      recordedAt: now,
      status: initialStatus
    });

    if (this.persistenceFilePath) {
      this.persistToDisk();
    }

    return { duplicate: false, eventId: normalized };
  }

  public markStatus(eventId: string, status: 'PROCESSED' | 'FAILED' | 'DUPLICATE'): void {
    const normalized = String(eventId || '').trim();
    const entry = this.events.get(normalized);
    if (entry) {
      entry.status = status;
      if (this.persistenceFilePath) {
        this.persistToDisk();
      }
    }
  }

  public getStats(): WebhookDeduplicationStats {
    return {
      totalTracked: this.events.size,
      duplicateCount: this.duplicateCount,
      evictionCount: this.evictionCount
    };
  }

  public clear(options?: { deleteDiskSnapshot?: boolean }): void {
    this.events.clear();
    this.duplicateCount = 0;
    this.evictionCount = 0;
    if (options?.deleteDiskSnapshot && this.persistenceFilePath && fs.existsSync(this.persistenceFilePath)) {
      try {
        fs.unlinkSync(this.persistenceFilePath);
      } catch {}
    }
  }
}

export interface QuarantinedWebhookEvent {
  eventId: string;
  provider: SupportedWebhookProvider;
  error: string;
  payloadSummary: string;
  timestamp: string;
  retryCount: number;
}

/**
 * Webhook Reliability Queue & Dead-Letter Quarantine Manager.
 * Provides bounded exponential backoff retries, poison-pill isolation, and durable persistence.
 */
export class WebhookReliabilityQueue {
  private static instance: WebhookReliabilityQueue;
  private readonly quarantine: QuarantinedWebhookEvent[] = [];
  private readonly MAX_QUARANTINE_SIZE = 500;
  private persistenceFilePath?: string;

  private constructor() {}

  public static getInstance(): WebhookReliabilityQueue {
    if (!WebhookReliabilityQueue.instance) {
      WebhookReliabilityQueue.instance = new WebhookReliabilityQueue();
    }
    return WebhookReliabilityQueue.instance;
  }

  public setPersistenceFilePath(filePath: string, autoLoad = true): void {
    this.persistenceFilePath = filePath;
    if (autoLoad) {
      this.loadQuarantineFromDisk();
    }
  }

  public getPersistencePath(): string | undefined {
    return this.persistenceFilePath;
  }

  public loadQuarantineFromDisk(customPath?: string): number {
    const targetPath = customPath || this.persistenceFilePath;
    if (!targetPath || !fs.existsSync(targetPath)) return 0;
    try {
      const raw = fs.readFileSync(targetPath, 'utf8');
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        this.quarantine.length = 0;
        for (const item of data) {
          if (this.quarantine.length < this.MAX_QUARANTINE_SIZE) {
            this.quarantine.push(item);
          }
        }
        return this.quarantine.length;
      }
    } catch {}
    return 0;
  }

  private lastPersistTime?: number;

  public getLastPersistTime(): number | undefined {
    return this.lastPersistTime;
  }

  public persistQuarantineToDisk(customPath?: string): boolean {
    const targetPath = customPath || this.persistenceFilePath;
    if (!targetPath) return false;
    try {
      const dir = path.dirname(targetPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tempPath = `${targetPath}.tmp.${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      fs.writeFileSync(tempPath, JSON.stringify(this.quarantine, null, 2), 'utf8');
      fs.renameSync(tempPath, targetPath);
      this.lastPersistTime = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Executes an asynchronous webhook processing task with bounded jittered exponential backoff.
   */
  public async executeWithRetry<T>(
    fn: (attempt: number) => Promise<T>,
    options: {
      maxRetries?: number;
      baseDelayMs?: number;
      maxDelayMs?: number;
      onRetry?: (attempt: number, error: any) => void;
    } = {}
  ): Promise<T> {
    const maxRetries = options.maxRetries ?? 3;
    const baseDelayMs = options.baseDelayMs ?? 200;
    const maxDelayMs = options.maxDelayMs ?? 2000;

    let lastError: any;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await fn(attempt);
      } catch (err: any) {
        lastError = err;
        if (options.onRetry) {
          options.onRetry(attempt, err);
        }
        if (attempt < maxRetries) {
          const delay = Math.min(baseDelayMs * Math.pow(2, attempt - 1), maxDelayMs);
          const jitter = Math.floor(Math.random() * 50);
          await new Promise((r) => setTimeout(r, delay + jitter));
        }
      }
    }
    throw lastError;
  }

  /**
   * Traps failed events into the quarantine registry for post-incident triage.
   */
  public quarantineEvent(params: {
    eventId: string;
    provider: SupportedWebhookProvider;
    error: string;
    payload?: any;
    retryCount?: number;
  }): void {
    if (this.quarantine.length >= this.MAX_QUARANTINE_SIZE) {
      this.quarantine.shift();
    }
    const payloadStr =
      typeof params.payload === 'object'
        ? JSON.stringify(params.payload).slice(0, 300)
        : String(params.payload || '').slice(0, 300);

    this.quarantine.push({
      eventId: params.eventId,
      provider: params.provider,
      error: params.error,
      payloadSummary: payloadStr,
      timestamp: new Date().toISOString(),
      retryCount: params.retryCount ?? 0
    });

    if (this.persistenceFilePath) {
      this.persistQuarantineToDisk();
    }
  }

  public getQuarantineList(): QuarantinedWebhookEvent[] {
    return [...this.quarantine];
  }

  public clearQuarantine(options?: { deleteDiskSnapshot?: boolean }): void {
    this.quarantine.length = 0;
    if (options?.deleteDiskSnapshot && this.persistenceFilePath && fs.existsSync(this.persistenceFilePath)) {
      try {
        fs.unlinkSync(this.persistenceFilePath);
      } catch {}
    }
  }
}

export const webhookQueue = WebhookReliabilityQueue.getInstance();
