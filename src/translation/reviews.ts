import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { TranslationFileError, TranslationFiles, type FileSegment, type ImportedSegment } from 'supertext-sdk';
import { verifyWebhook, WebhookEventTypes } from 'supertext-sdk/v2';
import { extractItem, type Kind } from '../hubspot/content.js';
import { errorInfo, LocalizedError } from '../i18n/error.js';
import { PLUGIN_NAME } from '../reporting.js';
import type { Politeness, ReviewFile, SupertextClient } from '../supertext/client.js';
import { fromSdk } from '../supertext/client.js';
import type { Account, Review, ReviewItem, Store } from '../store/store.js';
import { fileSegments, writeImported } from './files.js';
import { prepareItem, MAX_BATCH, type JobDeps, type PreparedItem } from './jobs.js';
import { hubspotCode, sameLanguage, supertextSource, supertextTarget, supportsPoliteness } from './languages.js';

/**
 * Reviewed translation: Supertext's AI translation, checked by a linguist (the platform API's
 * fused file service). Only with the platform API (*Classic API* unticked).
 *
 * 1. `quoteReview`: the selected items' texts (the same segments as a translation file, keyed
 *    `<item ID>/<field path>`) go into one HTML file per source language and target language
 *    (`TranslationFiles.exportHtml`), and Supertext quotes each. The files wait in memory under a
 *    token (QUOTE_TTL_MS, for the person who asked; one instance, see docs/DEVELOPER.md).
 * 2. `placeReview`: one order per file, a `Review` per order, then `ensureWebhook`.
 * 3. Supertext calls `/webhooks/reviews/<account ID>` (Standard Webhooks signature, the secret
 *    stored encrypted per account); `handleWebhook` checks the review it names. Without the
 *    webhook (an app Supertext can't reach), *Update status* on the History page does.
 * 4. `checkReview`: status → on `completed` the file is downloaded and each item written like an
 *    imported translation file (`writeImported`, overwriting, publishing per the settings), once.
 *
 * A briefing orders Optimisation, none Verification.
 */

/** A quote is valid this long. */
export const QUOTE_TTL_MS = 60 * 60 * 1000;
/** Longest briefing sent to Supertext. */
export const MAX_BRIEFING = 2000;

export type ReviewDeps = Pick<JobDeps, 'store' | 'hubspot'> & {
  supertext: (account: Account) => Pick<
    SupertextClient,
    'reviewAvailable' | 'quoteReview' | 'orderReview' | 'reviewStatus' | 'downloadReview' | 'createReviewWebhook' | 'deleteWebhook' | 'classic'
  >;
  /** The app's public address (APP_URL): the webhook's base. */
  appUrl: string;
  now?: () => number;
};

interface QuotedFile extends ReviewFile {
  language: string;
  items: ReviewItem[];
  price: number;
  currency: string;
  words: number;
  seconds: number;
  service: string;
}

interface StoredQuote {
  accountId: string;
  user: string;
  kind: Kind;
  briefing: string | null;
  /** Optimise your review: the briefing given with the order replaces the one priced with. */
  optimise: boolean;
  files: QuotedFile[];
  expires: number;
}

const quotes = new Map<string, StoredQuote>();

export interface ReviewQuote {
  token: string;
  price: number;
  currency: string;
  words: number;
  /** Expected delivery of the last file (ISO). */
  due: string;
  service: string;
  items: number;
  orders: number;
  /** Items left out, with why. */
  /** `language`: `name` is a HubSpot language code (the whole language was left out). */
  skipped: { name: string; reason: string; language?: boolean; target?: string }[];
}

/** How long a language pair's expert review availability (`GET /features`, or a refusal) is remembered. */
const AVAILABILITY_TTL_MS = 60 * 60 * 1000;
const availability = new Map<string, { available: boolean; expires: number }>();

/** Whether a quote refusal says the pair has no expert review ("Optimisation is not available for en → nl …"). */
function isUnavailableRefusal(error: unknown): boolean {
  const info = errorInfo(error);
  const text = `${info.message ?? ''} ${(error as { detail?: unknown })?.detail ?? ''}`;
  // Live (December 2026): 422 invalid_request; any other refusal (4xx) with the same words counts too.
  return (info.code === 'invalidRequest' || info.code === 'http') && /\bnot available for\b/i.test(text);
}

/** Expert review for one pair: false only when Supertext says so; unknown (null) counts as available. */
async function pairAvailable(supertext: Pick<SupertextClient, 'reviewAvailable'>, accountId: string, source: string, target: string, now: number): Promise<boolean> {
  const key = `${accountId}|${source}|${target}`;
  const known = availability.get(key);
  if (known && known.expires > now) return known.available;
  const answer = await supertext.reviewAvailable(source, target);
  if (answer === null) return true;
  availability.set(key, { available: answer, expires: now + AVAILABILITY_TTL_MS });
  return answer;
}

function rememberUnavailable(accountId: string, source: string, target: string, now: number): void {
  availability.set(`${accountId}|${source}|${target}`, { available: false, expires: now + AVAILABILITY_TTL_MS });
}

/** Test hook: forget what is known about language pairs. */
export function forgetAvailability(): void {
  availability.clear();
}

/**
 * The chosen languages (HubSpot codes) that have no expert review yet from any of the sources
 * (HubSpot codes of the selected items; none selected: the account's source language, else auto).
 */
export async function unavailableLanguages(deps: ReviewDeps, account: Account, languages: string[], sources: string[]): Promise<string[]> {
  const supertext = deps.supertext(account);
  if (supertext.classic) return [];
  const now = (deps.now ?? Date.now)();
  const from = [...new Set((sources.length > 0 ? sources : [hubspotCode(account.sourceLanguage)]).map((s) => {
    try {
      return supertextSource(s, account.languageCodes);
    } catch {
      return '';
    }
  }))];
  const result: string[] = [];
  for (const language of [...new Set(languages)]) {
    let target: string;
    try {
      target = supertextTarget(language, account.languageCodes);
    } catch {
      continue; // no Supertext code: the price says so
    }
    let any = false;
    for (const source of from) {
      if (sameLanguage(language, source) || (await pairAvailable(supertext, account.accountId, source, target, now))) {
        any = true;
        break;
      }
    }
    if (!any) result.push(language);
  }
  return result;
}

export interface QuoteRequest {
  kind: Kind;
  itemIds: string[];
  languages: string[];
  briefing?: string;
  /**
   * Optimise your review (Supertext's Optimisation). The price comes as soon as the box is ticked,
   * before a briefing is written: the quote then prices Optimisation with PRICING_BRIEFING, and the
   * order needs the real briefing (placeReview).
   */
  optimise?: boolean;
  /** Who asks: only they can order it. */
  user: string;
}

/** Stands in for a briefing not written yet, only to price Optimisation (never ordered with it). */
export const PRICING_BRIEFING = 'Optimisation';

export const briefingOf = (text: string | undefined | null): string | null => {
  const trimmed = (text ?? '').trim();
  return trimmed ? trimmed.slice(0, MAX_BRIEFING) : null;
};

const SEPARATOR = '/';
const fileKey = (itemId: string, key: string) => `${itemId}${SEPARATOR}${key}`;
const reference = (accountId: string, kind: Kind, language: string) =>
  ['review', accountId, kind, language].map(encodeURIComponent).join(':');

/** Whether reviewed translation can be ordered for the account: the platform API. */
export const reviewsAvailable = (client: Pick<SupertextClient, 'classic'>): boolean => !client.classic;

/** Gets the price of a reviewed translation of items into languages. */
export async function quoteReview(deps: ReviewDeps, account: Account, request: QuoteRequest): Promise<ReviewQuote> {
  const supertext = deps.supertext(account);
  if (!reviewsAvailable(supertext)) {
    throw new LocalizedError('Expert review needs the platform API: untick Classic API under Settings.', 'reviewNeedsPlatform');
  }
  const itemIds = [...new Set(request.itemIds)];
  const languages = [...new Set(request.languages)];
  if (itemIds.length === 0 || languages.length === 0) throw new LocalizedError('Select an item and at least one language.', 'select');
  if (itemIds.length > MAX_BATCH) throw new LocalizedError(`Select at most ${MAX_BATCH} items.`, 'tooMany', { max: MAX_BATCH });
  const optimise = Boolean(request.optimise) || briefingOf(request.briefing) !== null;
  const briefing = optimise ? (briefingOf(request.briefing) ?? PRICING_BRIEFING) : null;
  const skipped: ReviewQuote['skipped'] = [];
  const open = await openItems(deps.store, account.accountId);

  // Source language (Supertext code) → items with their segments.
  const groups = new Map<string, { item: PreparedItem; segments: FileSegment[] }[]>();
  for (const itemId of itemIds) {
    let item: PreparedItem;
    try {
      item = await prepareItem(deps, account, request.kind, itemId);
    } catch (error) {
      skipped.push({ name: itemId, reason: errorInfo(error).code ?? 'error' });
      continue;
    }
    const segments = fileSegments(extractItem(request.kind, item.draft).extraction);
    if (segments.length === 0) {
      skipped.push({ name: item.info.name, reason: 'fileNothing' });
      continue;
    }
    let source: string;
    try {
      source = supertextSource(item.itemLanguage, account.languageCodes);
    } catch (error) {
      throw fromSdk(error);
    }
    const list = groups.get(source) ?? [];
    list.push({ item, segments });
    groups.set(source, list);
  }

  const supertextFiles: QuotedFile[] = [];
  const now = (deps.now ?? Date.now)();
  for (const language of languages) {
    let target: string;
    try {
      target = supertextTarget(language, account.languageCodes);
    } catch (error) {
      throw fromSdk(error);
    }
    const politeness: Politeness = supportsPoliteness(target) ? account.tone : 'default';
    for (const [source, entries] of groups) {
      const items = entries.filter(({ item }) => {
        if (sameLanguage(language, item.itemLanguage)) {
          skipped.push({ name: item.info.name, reason: 'sameLanguage', target: language });
          return false;
        }
        if (open.has(`${request.kind}|${item.info.id}|${language}`)) {
          skipped.push({ name: item.info.name, reason: 'reviewOpen', target: language });
          return false;
        }
        return true;
      });
      if (items.length === 0) continue;
      // Not every language pair has expert review yet: those items are left out and named.
      const leaveOut = () => {
        if (!skipped.some((s) => s.language && s.name === language)) skipped.push({ name: language, reason: 'reviewUnavailable', language: true });
      };
      if (!(await pairAvailable(supertext, account.accountId, source, target, now))) {
        leaveOut();
        continue;
      }
      const html = TranslationFiles.exportHtml({
        plugin: PLUGIN_NAME,
        reference: reference(account.accountId, request.kind, language),
        sourceLanguage: source || 'und',
        targetLanguage: target,
        segments: items.flatMap(({ item, segments }) => segments.map((s) => ({ ...s, key: fileKey(item.info.id, s.key) }))),
      });
      const file: ReviewFile = {
        html,
        filename: `hubspot-${request.kind}-${source || 'auto'}-${language}.html`.replace(/[^A-Za-z0-9_.-]+/g, '_'),
        source,
        target,
        politeness,
        briefing,
      };
      let quote;
      try {
        quote = await supertext.quoteReview(file);
      } catch (error) {
        // Supertext refuses a pair /features didn't rule out: remembered and left out like the others.
        if (!isUnavailableRefusal(error)) throw error;
        rememberUnavailable(account.accountId, source, target, now);
        leaveOut();
        continue;
      }
      const [currency = '', price = 0] = Object.entries(quote.prices)[0] ?? [];
      supertextFiles.push({
        ...file,
        language,
        items: items.map(({ item }) => ({ itemId: item.info.id, name: item.info.name })),
        price,
        currency: currency.toUpperCase(),
        words: quote.wordCount,
        seconds: quote.estimatedDurationSeconds,
        service: quote.serviceLabel,
      });
    }
  }
  if (supertextFiles.length === 0 && skipped.some((s) => s.reason === 'reviewUnavailable')) {
    throw new LocalizedError('Expert review is not available yet for this language combination.', 'reviewUnavailable');
  }
  if (supertextFiles.length === 0) throw new LocalizedError('Nothing to translate.', 'fileNothing');
  const currencies = new Set(supertextFiles.map((f) => f.currency));
  if (currencies.size > 1) throw new LocalizedError('Supertext quoted different currencies; order the languages separately.', 'reviewCurrencies');

  for (const [token, stored] of quotes) if (stored.expires < now) quotes.delete(token);
  const token = randomBytes(24).toString('base64url');
  quotes.set(token, { accountId: account.accountId, user: request.user, kind: request.kind, briefing, optimise, files: supertextFiles, expires: now + QUOTE_TTL_MS });
  const seconds = Math.max(...supertextFiles.map((f) => f.seconds));
  return {
    token,
    price: Math.round(supertextFiles.reduce((sum, f) => sum + f.price, 0) * 100) / 100,
    currency: supertextFiles[0].currency,
    words: supertextFiles.reduce((sum, f) => sum + f.words, 0),
    due: new Date(now + seconds * 1000).toISOString(),
    service: supertextFiles[0].service,
    items: new Set(supertextFiles.flatMap((f) => f.items.map((i) => i.itemId))).size,
    orders: supertextFiles.length,
    skipped,
  };
}

/** Orders a quote (once). Returns the reviews placed; files that failed are in `errors`. */
export async function placeReview(
  deps: ReviewDeps,
  account: Account,
  token: string,
  user: string,
  /** The briefing as it is now (Optimise your review): replaces the one the price was got with. */
  briefingNow?: string,
): Promise<{ reviews: Review[]; errors: ReturnType<typeof errorInfo>[] }> {
  const stored = quotes.get(token);
  const now = (deps.now ?? Date.now)();
  if (!stored || stored.accountId !== account.accountId || stored.user !== user || stored.expires < now) {
    throw new LocalizedError('The price is no longer valid. Check the new price and order again.', 'reviewQuoteExpired');
  }
  if (stored.optimise) {
    // The order carries the briefing written by now; the placeholder of the price is never sent.
    const written = briefingOf(briefingNow) ?? (stored.briefing !== PRICING_BRIEFING ? stored.briefing : null);
    if (!written) throw new LocalizedError('An optimised review needs a briefing for your reviewer.', 'reviewNeedsBriefing');
    stored.briefing = written;
    stored.files = stored.files.map((file) => ({ ...file, briefing: written }));
  }
  // One order per quote: a second click must not order again.
  quotes.delete(token);
  const supertext = deps.supertext(account);
  const reviews: Review[] = [];
  const errors: ReturnType<typeof errorInfo>[] = [];
  for (const file of stored.files) {
    try {
      const order = await supertext.orderReview(file);
      const review: Review = {
        id: randomUUID(),
        accountId: account.accountId,
        kind: stored.kind,
        language: file.language,
        translationId: order.translationId,
        status: 'ordered',
        items: file.items,
        service: order.serviceLabel || file.service,
        ...(stored.briefing ? { briefing: stored.briefing } : {}),
        price: file.price,
        currency: file.currency,
        words: file.words,
        due: new Date(now + file.seconds * 1000).toISOString(),
        ...(user ? { startedBy: user } : {}),
        createdAt: new Date(now).toISOString(),
      };
      await deps.store.saveReview(review);
      reviews.push(review);
    } catch (error) {
      errors.push(errorInfo(error));
    }
  }
  if (reviews.length > 0) await ensureWebhook(deps, account);
  return { reviews, errors };
}

/** The items with a review on its way: `<kind>|<item ID>|<language>`. */
async function openItems(store: Store, accountId: string): Promise<Set<string>> {
  const open = new Set<string>();
  for (const review of await store.reviews(accountId, 500)) {
    if (review.status !== 'ordered') continue;
    for (const item of review.items) open.add(`${review.kind}|${item.itemId}|${review.language}`);
  }
  return open;
}

export const webhookUrl = (appUrl: string, accountId: string) => `${appUrl}/webhooks/reviews/${encodeURIComponent(accountId)}`;

/** Whether Supertext can call an address: https and a public host. */
export function isPublicUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (parsed.protocol !== 'https:' || !host.includes('.') || host === 'localhost') return false;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.includes(':')) return false;
  return !/\.(localhost|local|test|internal|lan|example|invalid)$/.test(host);
}

/** A short, non-reversible tag of a key. */
export const keyTag = (apiKey: string): string => createHash('sha256').update(apiKey).digest('hex').slice(0, 16);

/**
 * Registers Supertext's webhook for the account's reviewed translations once per address and key.
 * Never fails an order: *Update status* is the fallback.
 */
export async function ensureWebhook(deps: ReviewDeps, account: Account): Promise<void> {
  const url = webhookUrl(deps.appUrl, account.accountId);
  if (!isPublicUrl(url)) return;
  try {
    const tag = keyTag(account.apiKey || 'server');
    const stored = await deps.store.reviewWebhook(account.accountId);
    if (stored && stored.url === url && stored.keyTag === tag) return;
    const supertext = deps.supertext(account);
    if (stored && stored.keyTag === tag) await supertext.deleteWebhook(stored.id).catch(() => undefined);
    const hook = await supertext.createReviewWebhook(url);
    await deps.store.saveReviewWebhook(account.accountId, { id: hook.id, url, keyTag: tag, secret: hook.secret });
  } catch (error) {
    console.warn('Supertext: webhook for reviewed translations not registered:', error instanceof Error ? error.message : error);
  }
}

/**
 * Supertext's webhook call: verifies the signature with the account's secret and checks the review
 * it names. Returns the HTTP status to answer.
 */
export async function handleWebhook(
  deps: ReviewDeps,
  accountId: string,
  headers: Headers,
  rawBody: string,
  check: (account: Account, review: Review) => Promise<unknown>,
): Promise<number> {
  const hook = await deps.store.reviewWebhook(accountId);
  if (!hook) return 404;
  let event;
  try {
    event = await verifyWebhook(hook.secret, headers, rawBody);
  } catch {
    return 401;
  }
  if (event.type !== WebhookEventTypes.FUSED_FILE_COMPLETED && event.type !== WebhookEventTypes.FUSED_FILE_FAILED) return 200;
  const translationId = event.data.translation_id;
  if (typeof translationId !== 'string' || !/^[\w-]{1,64}$/.test(translationId)) return 200;
  const account = await deps.store.getAccount(accountId);
  if (!account) return 200;
  for (const review of await deps.store.reviews(accountId, 500)) {
    if (review.translationId === translationId && review.status === 'ordered') void check(account, review);
  }
  return 200;
}

/** Reviews being checked now: a webhook and *Update status* at the same time write once. */
const checking = new Set<string>();

/** Asks Supertext where a review is and writes a delivered one (once). */
export async function checkReview(deps: ReviewDeps, account: Account, review: Review): Promise<Review> {
  if (review.status !== 'ordered' || checking.has(review.id)) return review;
  checking.add(review.id);
  try {
    const current = (await deps.store.getReview(account.accountId, review.id)) ?? review;
    if (current.status !== 'ordered') return current;
    const supertext = deps.supertext(account);
    const status = await supertext.reviewStatus(current.translationId);
    current.checkedAt = new Date((deps.now ?? Date.now)()).toISOString();
    if (status.status === 'failed') {
      current.status = 'failed';
      current.error = errorInfo(new LocalizedError(status.error || 'Supertext could not complete the review.', 'reviewFailed'));
    } else if (status.status === 'completed') {
      const html = await supertext.downloadReview(current.translationId);
      if (html !== null) await writeReview(deps, account, current, html);
    }
    await deps.store.saveReview(current);
    return current;
  } finally {
    checking.delete(review.id);
  }
}

/** Writes a delivered review into the items' language versions. */
export async function writeReview(deps: ReviewDeps, account: Account, review: Review, html: string): Promise<void> {
  let file;
  try {
    [file] = TranslationFiles.read(html);
  } catch (error) {
    review.status = 'failed';
    review.error = errorInfo(error instanceof TranslationFileError ? new LocalizedError("Supertext's reviewed file couldn't be read.", 'reviewFile') : error);
    return;
  }
  for (const entry of review.items) {
    try {
      const item = await prepareItem(deps, account, review.kind, entry.itemId);
      entry.name = item.info.name;
      const prefix = `${item.info.id}${SEPARATOR}`;
      const current = fileSegments(extractItem(review.kind, item.draft).extraction).map((s) => ({ ...s, key: prefix + s.key }));
      const byKey = new Map<string, ImportedSegment>(
        TranslationFiles.importTranslations(file, current).map((r) => [r.key.slice(prefix.length), { ...r, key: r.key.slice(prefix.length) }]),
      );
      const written = await writeImported(
        item,
        { accountId: account.accountId, kind: review.kind, itemId: item.info.id, language: review.language },
        byKey,
        // Paid for: written even where the original changed since the order, over an existing version.
        { includeChanged: true, overwrite: true },
        account,
        deps,
      );
      Object.assign(entry, {
        state: written.state,
        targetId: written.targetId,
        published: written.published,
        publishError: written.publishError,
        ...(written.state ? {} : { error: errorInfo(new LocalizedError('Nothing in the reviewed file matched this item.', 'reviewNothing')) }),
      });
    } catch (error) {
      entry.state = 'failed';
      entry.error = errorInfo(error);
    }
  }
  review.status = 'written';
  review.writtenAt = new Date((deps.now ?? Date.now)()).toISOString();
}
