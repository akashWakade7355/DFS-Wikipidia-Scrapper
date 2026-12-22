import { mkdirSync, statfsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { DatabaseSync as DatabaseSyncHandle } from 'node:sqlite';
import type * as SQLite from 'node:sqlite';
import {
  ArticleIdentitySchema,
  LinkOptionSchema,
  type ArticleIdentity,
} from '@wikipath/shared';
import type { GraphObservation } from '../providers/graph-provider.js';
import { parseEnglishWikipediaArticleUrl } from './article-resolver.js';

const require = createRequire(import.meta.url);

function openDatabase(path: string): DatabaseSyncHandle {
  const sqlite = require('node:sqlite') as typeof SQLite;
  return new sqlite.DatabaseSync(path);
}

export const LIVE_WIKIPEDIA_CACHE_SOURCE = 'live-wikipedia';
export const ARTICLE_CACHE_SCHEMA_VERSION = 1;
export const ARTICLE_EXTRACTION_SCHEMA_VERSION = 1;
export const WIKIPEDIA_DATA_SOURCE_VERSION = 'mediawiki-action-parse-v1';
export const DEFAULT_ARTICLE_CACHE_MAX_BYTES = 1024 * 1024 * 1024;
export const DEFAULT_ARTICLE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_NEGATIVE_IDENTITY_CACHE_TTL_MS = 15 * 60 * 1000;
export const MINIMUM_FREE_DISK_BYTES = 25 * 1024 * 1024 * 1024;

export interface PersistentArticleCache {
  readonly source?: string;
  readonly sourceVersion?: string;
  getIdentity(reference: string): ArticleIdentity | undefined;
  putIdentity(identity: ArticleIdentity, resolvedAt?: string): void;
  getMissingIdentity(reference: string): boolean;
  putMissingIdentity(reference: string): void;
  getObservation(pageId: string): GraphObservation | undefined;
  putObservation(article: ArticleIdentity, observation: GraphObservation): void;
  recordFailure(): void;
  getStats(): ArticleCacheStats;
  close(): void;
}

export interface ArticleCacheStats {
  source: string;
  databasePath: string;
  databaseBytes: number;
  maxBytes: number;
  articles: number;
  observations: number;
  links: number;
  redirects: number;
  identityHits: number;
  identityMisses: number;
  observationHits: number;
  observationMisses: number;
  writes: number;
  expiredRecords: number;
  invalidations: number;
  skippedWrites: number;
  failures: number;
  negativeIdentityHits: number;
  negativeIdentityMisses: number;
  negativeIdentityWrites: number;
  expiredNegativeIdentities: number;
}

export interface SqliteArticleCacheOptions {
  databasePath?: string;
  maxBytes?: number;
  ttlMs?: number;
  source?: string;
  sourceVersion?: string;
  schemaVersion?: number;
  extractionSchemaVersion?: number;
  negativeIdentityTtlMs?: number;
  now?: () => number;
  freeBytes?: () => number;
}

interface CacheCounters {
  identityHits: number;
  identityMisses: number;
  observationHits: number;
  observationMisses: number;
  writes: number;
  expiredRecords: number;
  invalidations: number;
  skippedWrites: number;
  failures: number;
  negativeIdentityHits: number;
  negativeIdentityMisses: number;
  negativeIdentityWrites: number;
  expiredNegativeIdentities: number;
}

interface MetadataRow {
  schema_version: number;
  data_source_version: string;
  extraction_schema_version: number;
}

interface IdentityRow {
  page_id: string;
  title: string;
  canonical_url: string;
  namespace: number;
  redirect_chain_json: string;
  identity_cached_at: string;
}

interface ObservationRow {
  extraction_state: 'complete';
  outgoing_option_count: number;
  revision_id: string | null;
  retrieved_at: string;
  cached_at: string;
}

function defaultDatabasePath(): string {
  return join(homedir(), 'WikiPathData', 'database', 'graph.sqlite');
}

export function resolveArticleCachePath(value?: string): string {
  const pathValue = value?.trim() || defaultDatabasePath();
  const expanded =
    pathValue === '~'
      ? homedir()
      : pathValue.startsWith('~/')
        ? join(homedir(), pathValue.slice(2))
        : pathValue;
  return resolve(
    isAbsolute(expanded) ? expanded : join(process.cwd(), expanded),
  );
}

function aliasKey(title: string): string {
  const normalized = title.replaceAll('_', ' ').trim();
  return normalized.length
    ? `${normalized[0]!.toLocaleLowerCase('en-US')}${normalized.slice(1)}`
    : normalized;
}

function safeJsonParse<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function rowCount(
  database: DatabaseSyncHandle,
  table: string,
  source: string,
): number {
  const row = database
    .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE source = ?`)
    .get(source) as { count?: number } | undefined;
  return Number(row?.count ?? 0);
}

export class SqliteArticleCache implements PersistentArticleCache {
  readonly databasePath: string;
  readonly source: string;
  readonly maxBytes: number;
  private readonly ttlMs: number;
  private readonly negativeIdentityTtlMs: number;
  readonly sourceVersion: string;
  private readonly schemaVersion: number;
  private readonly extractionSchemaVersion: number;
  private readonly now: () => number;
  private readonly freeBytes: () => number;
  private readonly database: DatabaseSyncHandle;
  private closed = false;
  private counters: CacheCounters = {
    identityHits: 0,
    identityMisses: 0,
    observationHits: 0,
    observationMisses: 0,
    writes: 0,
    expiredRecords: 0,
    invalidations: 0,
    skippedWrites: 0,
    failures: 0,
    negativeIdentityHits: 0,
    negativeIdentityMisses: 0,
    negativeIdentityWrites: 0,
    expiredNegativeIdentities: 0,
  };

  constructor(options: SqliteArticleCacheOptions = {}) {
    this.databasePath = resolveArticleCachePath(options.databasePath);
    this.source = options.source ?? LIVE_WIKIPEDIA_CACHE_SOURCE;
    this.maxBytes = options.maxBytes ?? DEFAULT_ARTICLE_CACHE_MAX_BYTES;
    this.ttlMs = options.ttlMs ?? DEFAULT_ARTICLE_CACHE_TTL_MS;
    this.negativeIdentityTtlMs =
      options.negativeIdentityTtlMs ?? DEFAULT_NEGATIVE_IDENTITY_CACHE_TTL_MS;
    this.sourceVersion = options.sourceVersion ?? WIKIPEDIA_DATA_SOURCE_VERSION;
    this.schemaVersion = options.schemaVersion ?? ARTICLE_CACHE_SCHEMA_VERSION;
    this.extractionSchemaVersion =
      options.extractionSchemaVersion ?? ARTICLE_EXTRACTION_SCHEMA_VERSION;
    this.now = options.now ?? Date.now;
    this.freeBytes = options.freeBytes ?? (() => this.readFreeBytes());

    if (!Number.isSafeInteger(this.maxBytes) || this.maxBytes < 1024 * 1024) {
      throw new Error('SQLite article cache maxBytes must be at least 1 MiB');
    }
    if (!Number.isSafeInteger(this.ttlMs) || this.ttlMs <= 0) {
      throw new Error('SQLite article cache ttlMs must be a positive integer');
    }
    if (
      !Number.isSafeInteger(this.negativeIdentityTtlMs) ||
      this.negativeIdentityTtlMs <= 0 ||
      this.negativeIdentityTtlMs > 24 * 60 * 60 * 1000
    ) {
      throw new Error(
        'SQLite negative identity cache TTL must be between 1 ms and 24 hours',
      );
    }
    if (!this.source || !this.sourceVersion) {
      throw new Error('SQLite article cache source metadata cannot be empty');
    }

    mkdirSync(dirname(this.databasePath), { recursive: true });
    if (this.freeBytes() < MINIMUM_FREE_DISK_BYTES + 64 * 1024) {
      throw new Error(
        'SQLite article cache is disabled because less than 25 GiB of free disk space would remain',
      );
    }
    this.database = openDatabase(this.databasePath);
    try {
      this.database.exec('PRAGMA busy_timeout = 2500');
      this.database.exec('PRAGMA foreign_keys = ON');
      this.database.exec('PRAGMA journal_mode = DELETE');
      this.database.exec('PRAGMA synchronous = NORMAL');
      this.database.exec('PRAGMA temp_store = MEMORY');
      this.initializeSchema();
    } catch (error) {
      this.database.close();
      this.closed = true;
      throw error;
    }
  }

  getIdentity(reference: string): ArticleIdentity | undefined {
    this.ensureOpen();
    const requestedTitle =
      parseEnglishWikipediaArticleUrl(reference).requestedTitle;
    const row = this.database
      .prepare(
        `SELECT a.page_id, a.title, a.canonical_url, a.namespace,
                r.redirect_chain_json, a.identity_cached_at
         FROM redirects r
         JOIN articles a ON a.source = r.source AND a.page_id = r.page_id
         WHERE r.source = ? AND r.alias_key = ?`,
      )
      .get(this.source, aliasKey(requestedTitle)) as IdentityRow | undefined;

    if (!row) {
      this.counters.identityMisses += 1;
      return undefined;
    }
    if (!this.isFresh(row.identity_cached_at)) {
      this.deleteArticle(row.page_id);
      this.counters.expiredRecords += 1;
      this.counters.identityMisses += 1;
      return undefined;
    }

    const redirectChain = safeJsonParse<unknown>(row.redirect_chain_json, null);
    if (
      !Array.isArray(redirectChain) ||
      !redirectChain.every((item) => typeof item === 'string')
    ) {
      this.counters.failures += 1;
      this.counters.identityMisses += 1;
      return undefined;
    }
    const parsed = ArticleIdentitySchema.safeParse({
      pageId: row.page_id,
      title: row.title,
      canonicalUrl: row.canonical_url,
      namespace: row.namespace,
      requestedReference: reference,
      redirectChain,
    });
    if (!parsed.success) {
      this.counters.failures += 1;
      this.counters.identityMisses += 1;
      return undefined;
    }
    this.counters.identityHits += 1;
    return parsed.data;
  }

  putIdentity(identityValue: ArticleIdentity, resolvedAt?: string): void {
    this.ensureOpen();
    const parsed = ArticleIdentitySchema.safeParse(identityValue);
    if (!parsed.success) {
      this.counters.failures += 1;
      return;
    }
    const identity = parsed.data;
    const requestedTitle = parseEnglishWikipediaArticleUrl(
      identity.requestedReference,
    ).requestedTitle;
    const aliases = new Map<string, { title: string; chain: string[] }>();
    const chain = identity.redirectChain;
    if (chain.length > 0) {
      for (let index = 0; index < chain.length; index += 1) {
        const title = chain[index]!;
        const remaining = chain.slice(index);
        aliases.set(aliasKey(title), {
          title,
          chain: remaining.length > 1 ? remaining : [],
        });
      }
    }
    aliases.set(aliasKey(requestedTitle), {
      title: requestedTitle,
      chain: chain.length > 0 ? chain : [],
    });
    aliases.set(aliasKey(identity.title), { title: identity.title, chain: [] });

    const estimatedBytes =
      Buffer.byteLength(JSON.stringify(identity), 'utf8') +
      Buffer.byteLength(JSON.stringify([...aliases.values()]), 'utf8') +
      16_384;
    if (!this.canWrite(estimatedBytes)) return;
    const cachedAt =
      resolvedAt && Number.isFinite(Date.parse(resolvedAt))
        ? resolvedAt
        : new Date(this.now()).toISOString();

    this.transaction(() => {
      this.database
        .prepare(
          `INSERT INTO articles
             (source, page_id, title, canonical_url, namespace, identity_cached_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(source, page_id) DO UPDATE SET
             title = excluded.title,
             canonical_url = excluded.canonical_url,
             namespace = excluded.namespace,
             identity_cached_at = excluded.identity_cached_at`,
        )
        .run(
          this.source,
          identity.pageId,
          identity.title,
          identity.canonicalUrl,
          identity.namespace,
          cachedAt,
        );
      const insertRedirect = this.database.prepare(
        `INSERT INTO redirects
           (source, alias_key, alias_title, page_id, redirect_chain_json, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(source, alias_key) DO UPDATE SET
           alias_title = excluded.alias_title,
           page_id = excluded.page_id,
           redirect_chain_json = excluded.redirect_chain_json,
           resolved_at = excluded.resolved_at`,
      );
      for (const [key, alias] of aliases) {
        insertRedirect.run(
          this.source,
          key,
          alias.title,
          identity.pageId,
          JSON.stringify(alias.chain),
          cachedAt,
        );
        this.database
          .prepare(
            'DELETE FROM missing_references WHERE source = ? AND alias_key = ?',
          )
          .run(this.source, key);
      }
    });
    this.counters.writes += 1;
  }

  getMissingIdentity(reference: string): boolean {
    this.ensureOpen();
    const requestedTitle =
      parseEnglishWikipediaArticleUrl(reference).requestedTitle;
    const key = aliasKey(requestedTitle);
    const row = this.database
      .prepare(
        'SELECT expires_at FROM missing_references WHERE source = ? AND alias_key = ?',
      )
      .get(this.source, key) as { expires_at: string } | undefined;
    if (!row) {
      this.counters.negativeIdentityMisses += 1;
      return false;
    }
    const expiresAt = Date.parse(row.expires_at);
    if (!Number.isFinite(expiresAt) || expiresAt <= this.now()) {
      this.database
        .prepare(
          'DELETE FROM missing_references WHERE source = ? AND alias_key = ?',
        )
        .run(this.source, key);
      this.counters.expiredNegativeIdentities += 1;
      this.counters.negativeIdentityMisses += 1;
      return false;
    }
    this.counters.negativeIdentityHits += 1;
    return true;
  }

  putMissingIdentity(reference: string): void {
    this.ensureOpen();
    const requestedTitle =
      parseEnglishWikipediaArticleUrl(reference).requestedTitle;
    const key = aliasKey(requestedTitle);
    if (!this.canWrite(256)) return;
    const expiresAt = new Date(
      this.now() + this.negativeIdentityTtlMs,
    ).toISOString();
    this.database
      .prepare(
        `INSERT INTO missing_references (source, alias_key, expires_at)
         VALUES (?, ?, ?)
         ON CONFLICT(source, alias_key) DO UPDATE SET expires_at = excluded.expires_at`,
      )
      .run(this.source, key, expiresAt);
    this.counters.negativeIdentityWrites += 1;
  }

  getObservation(pageId: string): GraphObservation | undefined {
    this.ensureOpen();
    const row = this.database
      .prepare(
        `SELECT extraction_state, outgoing_option_count, revision_id,
                retrieved_at, cached_at
         FROM article_observations
         WHERE source = ? AND page_id = ?`,
      )
      .get(this.source, pageId) as ObservationRow | undefined;
    if (!row) {
      this.counters.observationMisses += 1;
      return undefined;
    }
    if (
      !this.isFresh(row.cached_at) ||
      row.extraction_state !== 'complete' ||
      !row.retrieved_at
    ) {
      this.database
        .prepare(
          'DELETE FROM article_observations WHERE source = ? AND page_id = ?',
        )
        .run(this.source, pageId);
      this.counters.expiredRecords += 1;
      this.counters.observationMisses += 1;
      return undefined;
    }

    const linkRows = this.database
      .prepare(
        `SELECT option_id, source_id, order_index, original_href, safe_click_url,
                observed_label, context, target_reference, target_page_id,
                redirect_chain_json, status, failure_reason
         FROM article_links WHERE source = ? AND source_page_id = ?
         ORDER BY order_index ASC`,
      )
      .all(this.source, pageId) as Array<Record<string, unknown>>;
    const options = [];
    for (let index = 0; index < linkRows.length; index += 1) {
      const link = linkRows[index]!;
      const parsed = LinkOptionSchema.safeParse({
        optionId: link['option_id'],
        sourceId: link['source_id'],
        orderIndex: link['order_index'],
        originalHref: link['original_href'],
        safeClickUrl: link['safe_click_url'],
        observedLabel: link['observed_label'],
        context: link['context'],
        targetReference: link['target_reference'],
        targetPageId: link['target_page_id'],
        redirectChain: safeJsonParse<unknown>(
          String(link['redirect_chain_json']),
          null,
        ),
        status: link['status'],
        ...(typeof link['failure_reason'] === 'string'
          ? { failureReason: link['failure_reason'] }
          : {}),
      });
      if (!parsed.success || parsed.data.orderIndex !== index) {
        this.counters.failures += 1;
        this.counters.observationMisses += 1;
        return undefined;
      }
      options.push(parsed.data);
    }
    if (row.outgoing_option_count !== options.length) {
      this.counters.failures += 1;
      this.counters.observationMisses += 1;
      return undefined;
    }
    this.counters.observationHits += 1;
    return {
      providerKind: 'cached',
      options,
      extractionState: row.extraction_state,
      outgoingOptionCount: row.outgoing_option_count,
      revisionId: row.revision_id,
      retrievedAt: row.retrieved_at,
      ...(this.source === LIVE_WIKIPEDIA_CACHE_SOURCE
        ? { dataSource: 'live-wikipedia' as const }
        : this.source.startsWith('kiwix:')
          ? { dataSource: 'kiwix' as const }
          : {}),
      snapshotVersion: this.source.startsWith('kiwix:')
        ? this.sourceVersion
        : null,
    };
  }

  putObservation(
    article: ArticleIdentity,
    observation: GraphObservation,
  ): void {
    this.ensureOpen();
    if (
      observation.extractionState !== 'complete' ||
      observation.outgoingOptionCount === null ||
      observation.outgoingOptionCount !== observation.options.length ||
      !observation.retrievedAt ||
      observation.options.some(
        (option, index) =>
          option.orderIndex !== index || option.sourceId !== article.pageId,
      )
    ) {
      return;
    }
    const estimatedBytes =
      Buffer.byteLength(JSON.stringify(observation), 'utf8') + 16_384;
    if (!this.canWrite(estimatedBytes)) return;
    const cachedAt = observation.retrievedAt;

    this.transaction(() => {
      this.database
        .prepare(
          `INSERT INTO article_observations
             (source, page_id, extraction_state, outgoing_option_count,
              revision_id, retrieved_at, cached_at, extraction_schema_version)
           VALUES (?, ?, 'complete', ?, ?, ?, ?, ?)
           ON CONFLICT(source, page_id) DO UPDATE SET
             extraction_state = 'complete',
             outgoing_option_count = excluded.outgoing_option_count,
             revision_id = excluded.revision_id,
             retrieved_at = excluded.retrieved_at,
             cached_at = excluded.cached_at,
             extraction_schema_version = excluded.extraction_schema_version`,
        )
        .run(
          this.source,
          article.pageId,
          observation.outgoingOptionCount,
          observation.revisionId,
          observation.retrievedAt,
          cachedAt,
          this.extractionSchemaVersion,
        );
      this.database
        .prepare(
          'DELETE FROM article_links WHERE source = ? AND source_page_id = ?',
        )
        .run(this.source, article.pageId);
      const insertLink = this.database.prepare(
        `INSERT INTO article_links
           (source, source_page_id, order_index, option_id, source_id,
            original_href, safe_click_url, observed_label, context,
            target_reference, target_page_id, redirect_chain_json, status,
            failure_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const option of observation.options) {
        insertLink.run(
          this.source,
          article.pageId,
          option.orderIndex,
          option.optionId,
          option.sourceId,
          option.originalHref,
          option.safeClickUrl,
          option.observedLabel,
          option.context,
          option.targetReference,
          option.targetPageId,
          JSON.stringify(option.redirectChain),
          option.status,
          option.failureReason ?? null,
        );
      }
    });
    this.counters.writes += 1;
  }

  recordFailure(): void {
    this.counters.failures += 1;
  }

  getStats(): ArticleCacheStats {
    this.ensureOpen();
    return {
      source: this.source,
      databasePath: this.databasePath,
      databaseBytes: this.databaseBytes(),
      maxBytes: this.maxBytes,
      articles: rowCount(this.database, 'articles', this.source),
      observations: rowCount(
        this.database,
        'article_observations',
        this.source,
      ),
      links: rowCount(this.database, 'article_links', this.source),
      redirects: rowCount(this.database, 'redirects', this.source),
      ...this.counters,
    };
  }

  close(): void {
    if (this.closed) return;
    this.database.close();
    this.closed = true;
  }

  private initializeSchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS cache_metadata (
        source TEXT PRIMARY KEY,
        schema_version INTEGER NOT NULL,
        data_source_version TEXT NOT NULL,
        extraction_schema_version INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS articles (
        source TEXT NOT NULL,
        page_id TEXT NOT NULL,
        title TEXT NOT NULL,
        canonical_url TEXT NOT NULL,
        namespace INTEGER NOT NULL CHECK (namespace = 0),
        identity_cached_at TEXT NOT NULL,
        PRIMARY KEY (source, page_id),
        FOREIGN KEY (source) REFERENCES cache_metadata(source) ON DELETE CASCADE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS article_observations (
        source TEXT NOT NULL,
        page_id TEXT NOT NULL,
        extraction_state TEXT NOT NULL CHECK (extraction_state = 'complete'),
        outgoing_option_count INTEGER NOT NULL CHECK (outgoing_option_count >= 0),
        revision_id TEXT,
        retrieved_at TEXT NOT NULL,
        cached_at TEXT NOT NULL,
        extraction_schema_version INTEGER NOT NULL,
        PRIMARY KEY (source, page_id),
        FOREIGN KEY (source, page_id) REFERENCES articles(source, page_id) ON DELETE CASCADE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS article_links (
        source TEXT NOT NULL,
        source_page_id TEXT NOT NULL,
        order_index INTEGER NOT NULL CHECK (order_index >= 0),
        option_id TEXT NOT NULL,
        source_id TEXT NOT NULL,
        original_href TEXT NOT NULL,
        safe_click_url TEXT NOT NULL,
        observed_label TEXT,
        context TEXT,
        target_reference TEXT NOT NULL,
        target_page_id TEXT,
        redirect_chain_json TEXT NOT NULL,
        status TEXT NOT NULL,
        failure_reason TEXT,
        PRIMARY KEY (source, source_page_id, order_index),
        FOREIGN KEY (source, source_page_id)
          REFERENCES article_observations(source, page_id) ON DELETE CASCADE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS redirects (
        source TEXT NOT NULL,
        alias_key TEXT NOT NULL,
        alias_title TEXT NOT NULL,
        page_id TEXT NOT NULL,
        redirect_chain_json TEXT NOT NULL,
        resolved_at TEXT NOT NULL,
        PRIMARY KEY (source, alias_key),
        FOREIGN KEY (source, page_id) REFERENCES articles(source, page_id) ON DELETE CASCADE
      ) STRICT;
      CREATE TABLE IF NOT EXISTS missing_references (
        source TEXT NOT NULL,
        alias_key TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        PRIMARY KEY (source, alias_key),
        FOREIGN KEY (source) REFERENCES cache_metadata(source) ON DELETE CASCADE
      ) STRICT;
      CREATE INDEX IF NOT EXISTS idx_article_links_target
        ON article_links(source, target_page_id);
      CREATE INDEX IF NOT EXISTS idx_redirects_page
        ON redirects(source, page_id);
      CREATE INDEX IF NOT EXISTS idx_observations_cached_at
        ON article_observations(source, cached_at);
    `);

    const metadata = this.database
      .prepare(
        `SELECT schema_version, data_source_version, extraction_schema_version
         FROM cache_metadata WHERE source = ?`,
      )
      .get(this.source) as MetadataRow | undefined;
    if (!metadata) {
      this.database
        .prepare(
          `INSERT INTO cache_metadata
             (source, schema_version, data_source_version,
              extraction_schema_version, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          this.source,
          this.schemaVersion,
          this.sourceVersion,
          this.extractionSchemaVersion,
          new Date(this.now()).toISOString(),
        );
    } else {
      if (metadata.schema_version > this.schemaVersion) {
        throw new Error(
          'SQLite article cache was created by a newer schema version',
        );
      }
      this.transaction(() => {
        if (
          metadata.schema_version !== this.schemaVersion ||
          metadata.data_source_version !== this.sourceVersion
        ) {
          this.deleteSourceData();
          this.counters.invalidations += 1;
        } else if (
          metadata.extraction_schema_version !== this.extractionSchemaVersion
        ) {
          this.database
            .prepare('DELETE FROM article_observations WHERE source = ?')
            .run(this.source);
          this.counters.invalidations += 1;
        }
        this.database
          .prepare(
            `UPDATE cache_metadata SET schema_version = ?,
               data_source_version = ?, extraction_schema_version = ?, updated_at = ?
             WHERE source = ?`,
          )
          .run(
            this.schemaVersion,
            this.sourceVersion,
            this.extractionSchemaVersion,
            new Date(this.now()).toISOString(),
            this.source,
          );
      });
    }

    const pageCount = Number(
      (
        this.database.prepare('PRAGMA page_count').get() as {
          page_count: number;
        }
      ).page_count,
    );
    const pageSize = Number(
      (this.database.prepare('PRAGMA page_size').get() as { page_size: number })
        .page_size,
    );
    const pageLimit = Math.floor(this.maxBytes / pageSize);
    if (pageLimit >= pageCount) {
      this.database.exec(`PRAGMA max_page_count = ${pageLimit}`);
    }
  }

  private deleteSourceData(): void {
    this.database
      .prepare('DELETE FROM missing_references WHERE source = ?')
      .run(this.source);
    this.database
      .prepare('DELETE FROM articles WHERE source = ?')
      .run(this.source);
  }

  private deleteArticle(pageId: string): void {
    this.database
      .prepare('DELETE FROM articles WHERE source = ? AND page_id = ?')
      .run(this.source, pageId);
  }

  private isFresh(timestamp: string): boolean {
    const storedAt = Date.parse(timestamp);
    const age = this.now() - storedAt;
    return Number.isFinite(storedAt) && age >= 0 && age < this.ttlMs;
  }

  private canWrite(estimatedBytes: number): boolean {
    const currentBytes = this.databaseBytes();
    const freeSpaceAllowance = estimatedBytes * 2 + 64 * 1024;
    if (
      currentBytes + estimatedBytes > this.maxBytes ||
      this.freeBytes() - freeSpaceAllowance < MINIMUM_FREE_DISK_BYTES
    ) {
      this.counters.skippedWrites += 1;
      return false;
    }
    return true;
  }

  private databaseBytes(): number {
    return ['', '-journal', '-wal', '-shm'].reduce((total, suffix) => {
      const path = `${this.databasePath}${suffix}`;
      try {
        return total + statSync(path).size;
      } catch {
        return total;
      }
    }, 0);
  }

  private readFreeBytes(): number {
    const usage = statfsSync(dirname(this.databasePath));
    return Number(usage.bavail) * Number(usage.bsize);
  }

  private transaction(operation: () => void): void {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      operation();
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      if (
        error instanceof Error &&
        /database or disk is full|full/i.test(error.message)
      ) {
        this.counters.skippedWrites += 1;
      }
      this.counters.failures += 1;
      throw error;
    }
  }

  private ensureOpen(): void {
    if (this.closed) throw new Error('SQLite article cache is closed');
  }
}
