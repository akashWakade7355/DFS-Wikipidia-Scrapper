import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { Request, Response } from 'express';

interface SessionRecord {
  expiresAt: number;
}

export interface LocalSessionManagerOptions {
  maxSessions?: number;
  retentionMs?: number;
  now?: () => number;
}

export class LocalSessionManager {
  readonly cookieName = 'wikipath_session';
  private readonly secret = randomBytes(32);
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly maxSessions: number;
  private readonly retentionMs: number;
  private readonly now: () => number;

  constructor(options: LocalSessionManagerOptions = {}) {
    this.maxSessions = options.maxSessions ?? 1_000;
    this.retentionMs = options.retentionMs ?? 60 * 60_000;
    this.now = options.now ?? Date.now;
  }

  getOrCreate(request: Request, response: Response): string {
    this.purgeExpired();
    const token = this.cookieValue(request);
    const ownerId = token ? this.verify(token) : null;
    const record = ownerId ? this.sessions.get(ownerId) : undefined;
    if (record && record.expiresAt > this.now()) {
      record.expiresAt = this.now() + this.retentionMs;
      return ownerId!;
    }

    if (this.sessions.size >= this.maxSessions) {
      throw new Error('The local session capacity has been reached');
    }
    const newOwnerId = randomUUID();
    this.sessions.set(newOwnerId, {
      expiresAt: this.now() + this.retentionMs,
    });
    const secure = request.secure ? '; Secure' : '';
    response.append(
      'Set-Cookie',
      `${this.cookieName}=${this.sign(newOwnerId)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(this.retentionMs / 1_000)}${secure}`,
    );
    return newOwnerId;
  }

  get size(): number {
    this.purgeExpired();
    return this.sessions.size;
  }

  private cookieValue(request: Request): string | null {
    const cookieHeader = request.headers.cookie;
    if (!cookieHeader) return null;
    const prefix = `${this.cookieName}=`;
    const cookie = cookieHeader
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix));
    return cookie?.slice(prefix.length) ?? null;
  }

  private sign(ownerId: string): string {
    const signature = createHmac('sha256', this.secret)
      .update(ownerId)
      .digest('base64url');
    return `${ownerId}.${signature}`;
  }

  private verify(token: string): string | null {
    const [ownerId, signature] = token.split('.');
    if (!ownerId || !signature) return null;
    const expected = createHmac('sha256', this.secret).update(ownerId).digest();
    const received = Buffer.from(signature, 'base64url');
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      return null;
    }
    return ownerId;
  }

  private purgeExpired(): void {
    const now = this.now();
    for (const [ownerId, record] of this.sessions) {
      if (record.expiresAt <= now) this.sessions.delete(ownerId);
    }
  }
}
