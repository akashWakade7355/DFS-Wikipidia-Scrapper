import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
import { KiwixPrototypeProvider } from '../src/providers/kiwix-prototype-provider.js';
import {
  createConfiguredMediaWikiScheduler,
  resolveMediaWikiConfiguration,
} from '../src/services/wikipedia-config.js';

const bookName = 'wikipedia_en_computer_nopic_2026-12';
const zimPath = join(homedir(), 'WikiPathData', 'zim', `${bookName}.zim`);
const localPages = process.argv.slice(2);
const titles = localPages.length
  ? localPages
  : ['Computer', 'Computer science', 'Artificial intelligence'];
if (titles.length < 1 || titles.length > 5) {
  throw new Error('The local benchmark accepts at most five article titles');
}
const sampleCount = titles.length;
const liveConfiguration = resolveMediaWikiConfiguration();
if (!liveConfiguration.liveEnabled) {
  throw new Error(
    'Live benchmarking is disabled by the existing project configuration',
  );
}
if (!existsSync(zimPath)) {
  throw new Error(`The verified local ZIM archive was not found at ${zimPath}`);
}

const bookBytes = statSync(zimPath).size;
const localProvider = new KiwixPrototypeProvider({ bookName });
const liveScheduler = createConfiguredMediaWikiScheduler();
const liveRunId = `module1-kiwix-benchmark-${randomUUID()}`;
const sampleRows: Array<Record<string, unknown>> = [];
const comparisons: Array<Record<string, unknown>> = [];
const startRss = process.memoryUsage().rss;

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function summarize(
  rows: Array<Record<string, unknown>>,
  fields: string[],
): Record<string, { average: number; median: number }> {
  return Object.fromEntries(
    fields.map((field) => {
      const values = rows.map((row) => Number(row[field] ?? 0));
      return [
        field,
        {
          average:
            values.reduce((sum, value) => sum + value, 0) / values.length,
          median: median(values),
        },
      ];
    }),
  );
}

function linksFromObservation(observation: {
  options: Array<{
    observedLabel: string | null;
    originalHref: string;
    targetReference: string;
  }>;
}) {
  return observation.options.map((option) => {
    let targetTitle = '';
    try {
      const url = new URL(option.targetReference, 'http://127.0.0.1:8179');
      if (
        url.hostname === 'en.wikipedia.org' &&
        url.pathname.startsWith('/wiki/')
      ) {
        targetTitle = decodeURIComponent(
          url.pathname.slice('/wiki/'.length),
        ).replaceAll('_', ' ');
      } else if (url.origin === 'http://127.0.0.1:8179') {
        const prefix = `/content/${bookName}/`;
        if (url.pathname.startsWith(prefix)) {
          targetTitle = decodeURIComponent(
            url.pathname.slice(prefix.length),
          ).replaceAll('_', ' ');
        }
      }
    } catch {
      targetTitle = '';
    }
    return {
      targetTitle: targetTitle.replace(/\s+/g, ' ').trim(),
      observedLabel: option.observedLabel,
      originalHref: option.originalHref,
    };
  });
}

function comparePage(
  title: string,
  live: {
    title: string;
    canonicalUrl: string;
    redirectChain: string[];
    revisionId: string | null;
    options: Array<{
      observedLabel: string | null;
      originalHref: string;
      targetReference: string;
    }>;
  },
  local: {
    canonicalTitle: string;
    articleUrl: string;
    redirectChain: string[];
    revisionId: null;
    options: Array<{
      observedLabel: string | null;
      originalHref: string;
      targetReference: string;
    }>;
  },
) {
  const liveLinks = linksFromObservation(live);
  const localLinks = linksFromObservation(local);
  const equalTitle =
    live.title.toLocaleLowerCase('en-US') ===
    local.canonicalTitle.toLocaleLowerCase('en-US');
  let matchingPrefix = 0;
  while (
    matchingPrefix < Math.min(liveLinks.length, localLinks.length) &&
    liveLinks[matchingPrefix]?.targetTitle.toLocaleLowerCase('en-US') ===
      localLinks[matchingPrefix]?.targetTitle.toLocaleLowerCase('en-US') &&
    liveLinks[matchingPrefix]?.observedLabel ===
      localLinks[matchingPrefix]?.observedLabel
  ) {
    matchingPrefix += 1;
  }
  const liveKeys = new Set(
    liveLinks.map(
      (link) =>
        `${link.targetTitle.toLocaleLowerCase('en-US')}\u0000${link.observedLabel ?? ''}`,
    ),
  );
  const localKeys = new Set(
    localLinks.map(
      (link) =>
        `${link.targetTitle.toLocaleLowerCase('en-US')}\u0000${link.observedLabel ?? ''}`,
    ),
  );
  return {
    requestedTitle: title,
    liveTitle: live.title,
    kiwixTitle: local.canonicalTitle,
    titlesMatch: equalTitle,
    liveCanonicalUrl: live.canonicalUrl,
    kiwixDerivedArticleUrl: local.articleUrl,
    liveRevisionId: live.revisionId,
    kiwixRevisionId: local.revisionId,
    liveRedirectChain: live.redirectChain,
    kiwixObservedRedirectChain: local.redirectChain,
    liveEligibleLinkCount: liveLinks.length,
    kiwixEligibleLinkCount: localLinks.length,
    orderedTitleAndLabelListsMatch:
      liveLinks.length === localLinks.length &&
      matchingPrefix === liveLinks.length,
    matchingOrderedPrefix: matchingPrefix,
    liveOnlyLinkEvidence: [...liveKeys].filter((key) => !localKeys.has(key))
      .length,
    kiwixOnlyLinkEvidence: [...localKeys].filter((key) => !liveKeys.has(key))
      .length,
    firstDifferentLiveLink: liveLinks[matchingPrefix] ?? null,
    firstDifferentKiwixLink: localLinks[matchingPrefix] ?? null,
  };
}

for (const title of titles) {
  const reference = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
  const localRuns = [];
  for (const pass of ['first_read', 'repeated_read']) {
    const beforeRss = process.memoryUsage().rss;
    const local = await localProvider.getArticle(reference);
    const afterRss = process.memoryUsage().rss;
    localRuns.push(local);
    sampleRows.push({
      provider: 'kiwix',
      title,
      pass,
      totalMs: local.totalMs,
      retrievalMs: local.retrievalMs,
      parsingMs: local.parsingMs,
      networkRequests: 0,
      httpRequests: local.httpRequests,
      cacheHits: 0,
      rssBeforeBytes: beforeRss,
      rssAfterBytes: afterRss,
      rssDeltaBytes: afterRss - beforeRss,
      eligibleLinkCount: local.outgoingOptionCount,
      contentPath: local.contentPath,
      redirects: local.redirectChain,
    });
  }

  const liveProvider = new MediaWikiProvider({
    runId: liveRunId,
    scheduler: liveScheduler,
  });
  for (const pass of ['first_read', 'repeated_read']) {
    const beforeRss = process.memoryUsage().rss;
    const startedAt = performance.now();
    const identityResult = await liveProvider.resolveArticle(reference);
    const observationResult = await liveProvider.getOutgoingOptions(
      identityResult.value,
    );
    const totalMs = performance.now() - startedAt;
    const afterRss = process.memoryUsage().rss;
    const profile = {
      resolutionMs: identityResult.profile?.resolutionMs ?? 0,
      parsingMs: observationResult.profile?.parsingMs ?? 0,
      schedulerWaitMs:
        (identityResult.profile?.schedulerWaitMs ?? 0) +
        (observationResult.profile?.schedulerWaitMs ?? 0),
      networkMs:
        (identityResult.profile?.networkMs ?? 0) +
        (observationResult.profile?.networkMs ?? 0),
    };
    sampleRows.push({
      provider: 'live_wikipedia',
      title,
      pass,
      totalMs,
      retrievalMs: profile.networkMs,
      parsingMs: profile.parsingMs,
      resolutionMs: profile.resolutionMs,
      schedulerWaitMs: profile.schedulerWaitMs,
      networkMs: profile.networkMs,
      networkRequests:
        identityResult.networkRequests + observationResult.networkRequests,
      httpRequests: 0,
      cacheHits: identityResult.cacheHits + observationResult.cacheHits,
      rssBeforeBytes: beforeRss,
      rssAfterBytes: afterRss,
      rssDeltaBytes: afterRss - beforeRss,
      eligibleLinkCount: observationResult.value.outgoingOptionCount,
      revisionId: observationResult.value.revisionId,
      redirects: identityResult.value.redirectChain,
    });
    if (pass === 'first_read') {
      const local = localRuns[0];
      if (local) {
        comparisons.push(
          comparePage(
            title,
            {
              title: identityResult.value.title,
              canonicalUrl: identityResult.value.canonicalUrl,
              redirectChain: identityResult.value.redirectChain,
              revisionId: observationResult.value.revisionId,
              options: observationResult.value.options,
            },
            local,
          ),
        );
      }
    }
  }
}

const liveRows = sampleRows.filter((row) => row.provider === 'live_wikipedia');
const localRows = sampleRows.filter((row) => row.provider === 'kiwix');
const liveFirstReads = liveRows.filter((row) => row.pass === 'first_read');
const liveRepeatedReads = liveRows.filter(
  (row) => row.pass === 'repeated_read',
);
const localFirstReads = localRows.filter((row) => row.pass === 'first_read');
const localRepeatedReads = localRows.filter(
  (row) => row.pass === 'repeated_read',
);
const localFastest = Math.min(
  ...localFirstReads.map((row) => Number(row.totalMs)),
);
const liveMedian = median(liveFirstReads.map((row) => Number(row.totalMs)));
const localMedian = median(localFirstReads.map((row) => Number(row.totalMs)));
const finalRss = process.memoryUsage().rss;
const report = {
  benchmark: 'Module 1 small provider comparison',
  sampleArticles: titles,
  sampleArticleCount: sampleCount,
  dataset: {
    bookName,
    filePath: zimPath,
    bytes: bookBytes,
    megabytesDecimal: Number((bookBytes / 1_000_000).toFixed(2)),
    gibibytes: Number((bookBytes / 1024 ** 3).toFixed(3)),
    revisionIdAvailable: false,
  },
  safeguards: {
    liveEnabled: liveConfiguration.liveEnabled,
    liveRequestCap: liveConfiguration.limits.maxRequests,
    minimumSerialSpacingMs: liveConfiguration.limits.minRequestIntervalMs,
    requestTimeoutMs: liveConfiguration.limits.requestTimeoutMs,
    runTimeoutMs: liveConfiguration.limits.maxRunDurationMs,
    responseByteCap: liveConfiguration.limits.maxResponseBytes,
    liveConcurrentRequests: 1,
    successfulLiveArticleObservations: liveRows.length,
    successfulKiwixArticleReads: localRows.length,
    actualLiveApiRequests: liveRows.reduce(
      (sum, row) => sum + Number(row.networkRequests),
      0,
    ),
  },
  averagesAndMedians: {
    liveFirstRead: summarize(liveFirstReads, [
      'totalMs',
      'retrievalMs',
      'parsingMs',
      'resolutionMs',
      'schedulerWaitMs',
      'networkMs',
      'networkRequests',
      'cacheHits',
    ]),
    liveRepeatedRead: summarize(liveRepeatedReads, [
      'totalMs',
      'retrievalMs',
      'parsingMs',
      'resolutionMs',
      'schedulerWaitMs',
      'networkMs',
      'networkRequests',
      'cacheHits',
    ]),
    kiwixFirstRead: summarize(localFirstReads, [
      'totalMs',
      'retrievalMs',
      'parsingMs',
      'httpRequests',
      'eligibleLinkCount',
    ]),
    kiwixRepeatedRead: summarize(localRepeatedReads, [
      'totalMs',
      'retrievalMs',
      'parsingMs',
      'httpRequests',
      'eligibleLinkCount',
    ]),
  },
  observedMedianFirstReadSpeedup: liveMedian / localMedian,
  fastestKiwixFirstReadMs: localFastest,
  memory: {
    initialRssBytes: startRss,
    finalRssBytes: finalRss,
    rssDeltaBytes: finalRss - startRss,
    peakRssKilobytes: process.resourceUsage().maxRSS,
  },
  sampleRows,
  comparisons,
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
