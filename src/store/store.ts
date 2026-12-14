import type { ImageRecord } from '../translation/images.js';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import type { ReporterState } from 'supertext-plugin-health';
import type { Tokens } from '../hubspot/client.js';
import type { Kind } from '../hubspot/content.js';
import type { ErrorInfo } from '../i18n/error.js';
import type { Politeness } from '../supertext/client.js';

/** A connected HubSpot account and its settings, keyed by HubSpot's account ID (hub ID). */
export interface Account {
  accountId: string;
  /** Shown in the app (the account's domain as HubSpot reports it). */
  accountName: string;
  /** OAuth tokens ('' after HubSpot refused them: the account has to connect again). Written only by `saveTokens`. */
  accessToken: string;
  refreshToken: string;
  /** Unix milliseconds. */
  tokenExpiresAt: number;
  /** The scopes HubSpot granted (the knowledge base needs its own, Service Hub Professional+). */
  scopes: string[];
  /** The account's own Supertext API key ('' = the server's, if SUPERTEXT_API_KEY_ACCOUNT is this account). */
  apiKey: string;
  /**
   * Read only, never stored: the database holds a Supertext API key that no configured encryption
   * key opens, so `apiKey` reads as ''. Saving the account then keeps the stored value, unless a
   * new key was entered or the key was removed on purpose (set this to false). Secrets.unreadable.
   */
  apiKeyUnreadable?: boolean;
  /**
   * *Classic API*: true = Supertext's API v1 (the key from supertext.com → Integrations → API),
   * false = the platform API (API v2, a workspace key `st_live_…`). Unset (accounts from before
   * the setting) = checked, see `usesClassicApi` in config.ts.
   */
  classicApi?: boolean;
  /** Settings → *Environment*: live (default), staging or testing; see environmentOf and API_URLS in config.ts. */
  environment?: 'live' | 'staging' | 'testing';
  tone: Politeness;
  /** HubSpot code of the content's language, used where an item has none set ("en"); '' = let Supertext detect it. */
  sourceLanguage: string;
  /** HubSpot codes of the languages to translate into, in the order shown. */
  targets: string[];
  /**
   * The language mapping: HubSpot code → Supertext code ("de" → "de-CH"), one for both
   * directions. A language without one is sent only if its HubSpot code is a Supertext code
   * as it is ("de-ch", "es"); otherwise it fails with `unsupportedLanguage`.
   */
  languageCodes: Record<string, string>;
  /**
   * HubSpot codes of the languages with *Translation review* on: translations into them go
   * through Supertext's review service (SUPERTEXT_REVIEW_URL), the others directly to Supertext.
   */
  reviewLanguages: string[];
  /**
   * Translate the address of new language versions: the last part of a page's or post's slug
   * and an article's path ("about-us" → "ueber-uns"). Existing versions keep theirs.
   */
  translateUrls: boolean;
  /**
   * Point links between pages, posts and articles to the version in the same language: when an
   * item is translated, and later, when an item it links to gets its translation. Beta, off by default.
   */
  translateLinks: boolean;
  /**
   * Publish each translation right away (pages, posts, articles; emails are never sent). Off by
   * default: every version is a draft to review and publish in HubSpot.
   */
  publishTranslations: boolean;
  /** "Send version information to Supertext" (SUPERTEXT_VERSION_REPORTS=0 turns it off for all accounts). */
  versionReports: boolean;
  /** The Commando Center reporter's state (Plugin Health's ReporterState JSON); see reporting.ts. */
  reporter?: ReporterState | null;
  connectedAt: string;
  /**
   * When the app noticed that HubSpot refused the account's tokens (the app was uninstalled in
   * HubSpot); unset while connected. Written only by `saveTokens`. The account's data is deleted
   * DELETE_AFTER_DAYS later (hubspot/installs.ts).
   */
  disconnectedAt?: string;
  /**
   * When the daily check first found tokens no configured encryption key opens; unset otherwise.
   * Written only by `Store.setUnreadableSince`. The account's data is deleted
   * DELETE_UNREADABLE_AFTER_DAYS later unless the key is configured again (hubspot/installs.ts).
   */
  unreadableSince?: string;
  /**
   * Sessions are valid only with this epoch (auth/session.ts); set when the account first
   * connects. Deleting the account (Disconnect) ends every session.
   */
  sessionEpoch?: string;
}

export const defaultAccount = (accountId: string): Account => ({
  accountId,
  accountName: '',
  accessToken: '',
  refreshToken: '',
  tokenExpiresAt: 0,
  scopes: [],
  apiKey: '',
  tone: 'default',
  sourceLanguage: 'en',
  targets: [],
  languageCodes: {},
  reviewLanguages: [],
  translateUrls: true,
  // Beta (November 2026): off until an administrator turns it on.
  translateLinks: false,
  publishTranslations: false,
  versionReports: true,
  reporter: null,
  connectedAt: new Date().toISOString(),
});

/** A language version the app made: source item × language → the version's ID. */
export interface Translation {
  kind: Kind;
  sourceId: string;
  language: string;
  targetId: string;
  updatedAt: string;
}

export type ResultState = 'created' | 'updated' | 'kept' | 'failed';

export interface JobItem {
  /** The item this result is for (batches; jobs before 1.4 had one item: the job's `itemId`). */
  itemId?: string;
  language: string;
  state: ResultState;
  targetId?: string;
  error?: ErrorInfo;
  /** Published right away (Settings → Publish translations right away). */
  published?: boolean;
  /** Publishing failed (or wasn't possible): the version stayed a draft. */
  publishError?: ErrorInfo;
  /** Images to check after an update (Links/Images): the original's image changed, or the version's couldn't be matched. */
  imagesToCheck?: number;
}

export interface Job {
  id: string;
  accountId: string;
  status: 'running' | 'done' | 'failed';
  kind: Kind;
  /** The first item (the only one before batches). */
  itemId: string;
  itemTitle: string;
  /** All items of a batch, in order (undefined: just `itemId`). */
  itemIds?: string[];
  /** Item ID → name, filled in as the items are loaded. */
  titles?: Record<string, string>;
  languages: string[];
  overwrite: boolean;
  items: JobItem[];
  /** Set when the whole job stopped (authentication, limit, HubSpot errors). */
  error?: ErrorInfo;
  /** Who started it (the HubSpot login of the session); unset for jobs before version 1.5. */
  startedBy?: string;
  createdAt: string;
  finishedAt?: string;
}

/** One item of a reviewed translation and what was written for it. */
export interface ReviewItem {
  itemId: string;
  name: string;
  state?: ResultState;
  targetId?: string;
  error?: ErrorInfo;
  published?: boolean;
  publishError?: ErrorInfo;
}

/**
 * A reviewed translation (AI translation checked by a Supertext linguist, the platform API's
 * fused file service): one file, i.e. the items of one kind from one source language into one
 * language. See translation/reviews.ts.
 */
export interface Review {
  id: string;
  accountId: string;
  kind: Kind;
  /** HubSpot code of the target language. */
  language: string;
  /** Supertext's ID of the order. */
  translationId: string;
  /** `ordered`: with the linguist; `written`: delivered and written into HubSpot. */
  status: 'ordered' | 'written' | 'failed';
  items: ReviewItem[];
  /** Verification or Optimisation, as Supertext names it. */
  service: string;
  briefing?: string;
  price: number;
  currency: string;
  words: number;
  /** Expected delivery (ISO). */
  due: string;
  startedBy?: string;
  error?: ErrorInfo;
  createdAt: string;
  checkedAt?: string;
  writtenAt?: string;
}

/** Supertext's webhook for an account's reviewed translations (the secret is stored encrypted). */
export interface ReviewWebhook {
  id: string;
  url: string;
  /** A short hash of the key it was registered with: a new key registers again. */
  keyTag: string;
  secret: string;
}

/**
 * A link in a translation the app wrote, to another page, post or article (Settings → Links):
 * `translated` points to the target's version in the translation's language, `waiting` still to
 * the original (no version yet; fixed when the app translates it), `kept` stays on the original
 * ("Keep the original link").
 */
export type LinkStatus = 'translated' | 'waiting' | 'kept';

/** A version's images as the app wrote them (Links/Images); see translation/images.ts. */
export interface VersionImages {
  kind: Kind;
  /** The version. */
  itemId: string;
  language: string;
  /** Its original. */
  sourceId: string;
  images: ImageRecord[];
}

export interface ContentLink {
  kind: Kind;
  itemId: string;
  language: string;
  targetKind: Kind;
  /** The original the link points to (its version in `language`, if any, is looked up in HubSpot). */
  targetId: string;
  status: LinkStatus;
  /** For a translated link: the address it points to (the version's draft address, as written). */
  href?: string;
}

export interface Store {
  getAccount(accountId: string): Promise<Account | undefined>;
  /** Saves the settings; keeps the stored tokens (only `saveTokens` writes them) and `reporter` (only `saveReporterState`). */
  saveAccount(account: Account): Promise<void>;
  /**
   * Stores new tokens (null: forget them, the account has to connect again). Null also records
   * `disconnectedAt` (the first time), new tokens clear it.
   */
  saveTokens(accountId: string, tokens: Tokens | null): Promise<void>;
  /**
   * Every account: whether it has tokens, and since when it hasn't (hubspot/installs.ts).
   * `unreadable`: it has tokens, but no configured encryption key opens them, so it is neither
   * connected nor safe to treat as disconnected (Secrets.unreadable).
   */
  accountStates(): Promise<{ accountId: string; connected: boolean; unreadable?: boolean; unreadableSince?: string; disconnectedAt?: string }[]>;
  /** Starts (an ISO date) or clears (null) the clock for an account whose tokens no key opens. */
  setUnreadableSince(accountId: string, at: string | null): Promise<void>;
  /** Stores only the reporter's state, so a report finishing late never overwrites newer settings. */
  saveReporterState(accountId: string, state: ReporterState): Promise<void>;
  /** Forgets everything about the account: settings, tokens, translations, jobs. */
  deleteAccount(accountId: string): Promise<void>;

  /** The language versions the app made for one kind: source ID → language → version ID. */
  translations(accountId: string, kind: Kind): Promise<Map<string, Record<string, string>>>;
  saveTranslation(accountId: string, translation: Translation): Promise<void>;

  /**
   * The links of one translation, as the app last wrote it. Replaces its links, except the ones
   * marked `kept`, which stay (and are stored as `kept` when they come again).
   */
  saveLinks(accountId: string, kind: Kind, itemId: string, language: string, links: { targetKind: Kind; targetId: string; status: 'translated' | 'waiting'; href?: string }[]): Promise<void>;
  /** All links of the account, sorted by language, translation and target. */
  allLinks(accountId: string): Promise<ContentLink[]>;
  /** Replaces a version's image record (written with every translation of it). */
  saveImages(accountId: string, record: VersionImages): Promise<void>;
  /** A version's image record, or undefined if the app never recorded one (written before 1.4). */
  imagesOf(accountId: string, kind: Kind, itemId: string): Promise<ImageRecord[] | undefined>;
  /** Every version's image record. */
  allImages(accountId: string): Promise<VersionImages[]>;
  /** The translations in `language` with a link waiting for `targetId` to be translated. */
  waitingFor(accountId: string, language: string, targetKind: Kind, targetId: string): Promise<{ kind: Kind; itemId: string }[]>;
  /** "Keep the original link" (true) or "Point to the translation" again (false, then `waiting` until checked). */
  setKept(accountId: string, kind: Kind, itemId: string, targetKind: Kind, targetId: string, kept: boolean): Promise<void>;
  /** The targets (`kind:id`) whose links in an item stay on the original. */
  keptLinks(accountId: string, kind: Kind, itemId: string): Promise<string[]>;

  saveJob(job: Job): Promise<void>;
  getJob(accountId: string, id: string): Promise<Job | undefined>;
  recentJobs(accountId: string, limit: number): Promise<Job[]>;
  /** A page of the account's jobs, newest first, with how many match (the History page). */
  findJobs(accountId: string, query: JobQuery): Promise<{ jobs: Job[]; total: number }>;
  /** Jobs still "running" after a restart are marked failed. */
  failRunningJobs(error: ErrorInfo): Promise<void>;

  saveReview(review: Review): Promise<void>;
  getReview(accountId: string, id: string): Promise<Review | undefined>;
  /** The account's reviewed translations, newest first. */
  reviews(accountId: string, limit: number): Promise<Review[]>;
  /** The account's webhook for reviewed translations, if registered. */
  reviewWebhook(accountId: string): Promise<ReviewWebhook | undefined>;
  saveReviewWebhook(accountId: string, webhook: ReviewWebhook): Promise<void>;
}

/** Which jobs the History page lists. */
export interface JobQuery {
  kind?: Kind;
  /** `problems`: stopped, or with a language that failed; `running`: still running. */
  outcome?: 'problems' | 'running';
  limit: number;
  offset: number;
}

/** Whether a job matches a query (the in-memory store; Postgres has the same in SQL). */
export function jobMatches(job: Job, query: Pick<JobQuery, 'kind' | 'outcome'>): boolean {
  if (query.kind && job.kind !== query.kind) return false;
  if (query.outcome === 'running') return job.status === 'running';
  if (query.outcome === 'problems') return job.status === 'failed' || job.items.some((item) => item.state === 'failed');
  return true;
}

export const newJobId = (): string => randomUUID();

/** AES-256-GCM for stored tokens and API keys. */
/**
 * Encrypts stored tokens and API keys (AES-256-GCM, random IV). Values carry the ID of their key
 * (`v2:<key id>:…`), so the key can be changed: the first key encrypts, every key decrypts (the
 * current one, previous ones from APP_ENCRYPTION_KEY_PREVIOUS, and the key derived from the
 * HubSpot client secret, which older versions used when APP_ENCRYPTION_KEY wasn't set).
 * PostgresStore.migrate() re-encrypts values that aren't on the current key yet. A value no key
 * opens is logged (never the value) and read as ''.
 */
/** AES-GCM authentication tag: the full 16 bytes. */
const TAG_BYTES = 16;

export class Secrets {
  private readonly keys: { id: string; key: Buffer }[];

  constructor(secret: string | string[]) {
    const secrets = [...new Set((Array.isArray(secret) ? secret : [secret]).filter(Boolean))];
    if (secrets.length === 0) throw new Error('An encryption key or the HubSpot client secret is required.');
    this.keys = secrets.map((value) => {
      const key = createHash('sha256').update(`supertext-hubspot:${value}`).digest();
      return { id: createHash('sha256').update(key).digest('hex').slice(0, 8), key };
    });
  }

  /** The ID of the key new values are encrypted with. */
  get currentKeyId(): string {
    return this.keys[0].id;
  }

  /** Whether a stored value is encrypted with the current key (or empty). */
  isCurrent(value: string): boolean {
    return !value || value.startsWith(`v2:${this.currentKeyId}:`);
  }

  encrypt(value: string): string {
    if (!value) return '';
    const { id, key } = this.keys[0];
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
    const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return ['v2', id, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
  }

  decrypt(value: string): string {
    if (!value) return '';
    const opened = this.open(value);
    if (opened.ok) return opened.plain;
    console.error(opened.why);
    return '';
  }

  /**
   * Whether a stored value holds something but no configured key opens it. Such a value is kept as
   * it is (it may open again once its key is configured), so callers must not mistake it for an
   * empty one and overwrite or delete it: `decrypt` reads both as ''.
   */
  unreadable(value: string): boolean {
    return Boolean(value) && !this.open(value).ok;
  }

  /** Decrypts without logging: the caller decides whether an unreadable value is worth a line. */
  private open(value: string): { ok: true; plain: string } | { ok: false; why: string } {
    const parts = value.split(':');
    // v1 (before key IDs): iv, tag, data; try every key.
    const [version] = parts;
    const [keyId, iv, tag, data] = version === 'v2' ? parts.slice(1) : version === 'v1' ? ['', ...parts.slice(1)] : [];
    if (!iv || !tag || !data) return { ok: false, why: 'Supertext: a stored secret has an unknown format; it is ignored.' };
    // A shortened tag would make forgeries easier: only full 16-byte tags are accepted.
    if (Buffer.from(tag, 'base64').length !== TAG_BYTES) {
      return { ok: false, why: 'Supertext: a stored secret has a shortened authentication tag; it is ignored.' };
    }
    const candidates = keyId ? this.keys.filter((k) => k.id === keyId) : this.keys;
    for (const { key } of candidates) {
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), { authTagLength: TAG_BYTES });
        decipher.setAuthTag(Buffer.from(tag, 'base64'));
        return { ok: true, plain: Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8') };
      } catch {
        // the next key
      }
    }
    return {
      ok: false,
      why: `Supertext: a stored secret could not be decrypted${keyId ? ` (key ${keyId} is not configured)` : ''}: set APP_ENCRYPTION_KEY_PREVIOUS to the key it was stored with.`,
    };
  }
}

/** In-memory store: tests, local development without a database, screenshots. */
export class MemoryStore implements Store {
  private readonly accounts = new Map<string, Account>();
  private readonly records = new Map<string, Translation[]>();
  private readonly jobs = new Map<string, Job>();
  /** accountId → links. */
  private readonly links = new Map<string, ContentLink[]>();
  private readonly images = new Map<string, VersionImages[]>();
  private readonly reviewList = new Map<string, Review>();
  private readonly hooks = new Map<string, ReviewWebhook>();

  async getAccount(accountId: string) {
    const account = this.accounts.get(accountId);
    return account ? structuredClone(account) : undefined;
  }

  async saveAccount(account: Account) {
    const stored = this.accounts.get(account.accountId);
    this.accounts.set(account.accountId, {
      ...structuredClone(account),
      accessToken: stored?.accessToken ?? '',
      refreshToken: stored?.refreshToken ?? '',
      tokenExpiresAt: stored?.tokenExpiresAt ?? 0,
      reporter: stored?.reporter ?? null,
      disconnectedAt: stored?.disconnectedAt,
      unreadableSince: stored?.unreadableSince,
    });
  }

  async saveTokens(accountId: string, tokens: Tokens | null) {
    const account = this.accounts.get(accountId);
    if (!account) return;
    account.accessToken = tokens?.accessToken ?? '';
    account.refreshToken = tokens?.refreshToken ?? '';
    account.tokenExpiresAt = tokens?.expiresAt ?? 0;
    if (tokens) delete account.disconnectedAt;
    else account.disconnectedAt ??= new Date().toISOString();
  }

  async accountStates() {
    return [...this.accounts.values()].map((a) => ({
      accountId: a.accountId,
      connected: Boolean(a.refreshToken),
      ...(a.disconnectedAt ? { disconnectedAt: a.disconnectedAt } : {}),
      ...(a.unreadableSince ? { unreadableSince: a.unreadableSince } : {}),
    }));
  }

  async setUnreadableSince(accountId: string, at: string | null) {
    const account = this.accounts.get(accountId);
    if (!account) return;
    if (at) account.unreadableSince = at;
    else delete account.unreadableSince;
  }

  async saveReporterState(accountId: string, state: ReporterState) {
    const account = this.accounts.get(accountId);
    if (account) account.reporter = structuredClone(state);
  }

  async deleteAccount(accountId: string) {
    this.accounts.delete(accountId);
    this.records.delete(accountId);
    this.links.delete(accountId);
    this.images.delete(accountId);
    this.hooks.delete(accountId);
    for (const [id, job] of this.jobs) if (job.accountId === accountId) this.jobs.delete(id);
    for (const [id, review] of this.reviewList) if (review.accountId === accountId) this.reviewList.delete(id);
  }

  async translations(accountId: string, kind: Kind) {
    const result = new Map<string, Record<string, string>>();
    for (const t of this.records.get(accountId) ?? []) {
      if (t.kind !== kind) continue;
      result.set(t.sourceId, { ...(result.get(t.sourceId) ?? {}), [t.language]: t.targetId });
    }
    return result;
  }

  async saveLinks(accountId: string, kind: Kind, itemId: string, language: string, links: { targetKind: Kind; targetId: string; status: 'translated' | 'waiting'; href?: string }[]) {
    const all = this.links.get(accountId) ?? [];
    const mine = (l: ContentLink) => l.kind === kind && l.itemId === itemId;
    const kept = all.filter((l) => mine(l) && l.status === 'kept');
    const isKept = (t: Kind, id: string) => kept.some((l) => l.targetKind === t && l.targetId === id);
    const fresh: ContentLink[] = [];
    for (const link of links) {
      if (isKept(link.targetKind, link.targetId) || fresh.some((l) => l.targetKind === link.targetKind && l.targetId === link.targetId)) continue;
      fresh.push({ kind, itemId, language, ...link });
    }
    this.links.set(accountId, [...all.filter((l) => !mine(l)), ...kept, ...fresh]);
  }

  async saveImages(accountId: string, record: VersionImages) {
    const list = (this.images.get(accountId) ?? []).filter((r) => !(r.kind === record.kind && r.itemId === record.itemId));
    this.images.set(accountId, [...list, structuredClone(record)]);
  }

  async imagesOf(accountId: string, kind: Kind, itemId: string) {
    const found = (this.images.get(accountId) ?? []).find((r) => r.kind === kind && r.itemId === itemId);
    return found ? structuredClone(found.images) : undefined;
  }

  async allImages(accountId: string) {
    return structuredClone(this.images.get(accountId) ?? []);
  }

  async allLinks(accountId: string) {
    return [...(this.links.get(accountId) ?? [])].sort(
      (a, b) => a.language.localeCompare(b.language) || a.itemId.localeCompare(b.itemId) || a.targetId.localeCompare(b.targetId),
    );
  }

  async waitingFor(accountId: string, language: string, targetKind: Kind, targetId: string) {
    return (this.links.get(accountId) ?? [])
      .filter((l) => l.status === 'waiting' && l.language === language && l.targetKind === targetKind && l.targetId === targetId)
      .map((l) => ({ kind: l.kind, itemId: l.itemId }));
  }

  async setKept(accountId: string, kind: Kind, itemId: string, targetKind: Kind, targetId: string, kept: boolean) {
    for (const l of this.links.get(accountId) ?? []) {
      if (l.kind === kind && l.itemId === itemId && l.targetKind === targetKind && l.targetId === targetId) l.status = kept ? 'kept' : 'waiting';
    }
  }

  async keptLinks(accountId: string, kind: Kind, itemId: string) {
    return (this.links.get(accountId) ?? [])
      .filter((l) => l.kind === kind && l.itemId === itemId && l.status === 'kept')
      .map((l) => `${l.targetKind}:${l.targetId}`);
  }


  async saveTranslation(accountId: string, translation: Translation) {
    const list = (this.records.get(accountId) ?? []).filter(
      (t) => !(t.kind === translation.kind && t.sourceId === translation.sourceId && t.language === translation.language),
    );
    list.push(structuredClone(translation));
    this.records.set(accountId, list);
  }

  async saveJob(job: Job) {
    this.jobs.set(job.id, structuredClone(job));
  }

  async getJob(accountId: string, id: string) {
    const job = this.jobs.get(id);
    return job && job.accountId === accountId ? structuredClone(job) : undefined;
  }

  async recentJobs(accountId: string, limit: number) {
    return [...this.jobs.values()]
      .filter((job) => job.accountId === accountId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((job) => structuredClone(job));
  }

  async findJobs(accountId: string, query: JobQuery) {
    const all = [...this.jobs.values()]
      .filter((job) => job.accountId === accountId && jobMatches(job, query))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { jobs: all.slice(query.offset, query.offset + query.limit).map((job) => structuredClone(job)), total: all.length };
  }

  async saveReview(review: Review) {
    this.reviewList.set(review.id, structuredClone(review));
  }

  async getReview(accountId: string, id: string) {
    const review = this.reviewList.get(id);
    return review && review.accountId === accountId ? structuredClone(review) : undefined;
  }

  async reviews(accountId: string, limit: number) {
    return [...this.reviewList.values()]
      .filter((review) => review.accountId === accountId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((review) => structuredClone(review));
  }

  async reviewWebhook(accountId: string) {
    const hook = this.hooks.get(accountId);
    return hook ? { ...hook } : undefined;
  }

  async saveReviewWebhook(accountId: string, webhook: ReviewWebhook) {
    this.hooks.set(accountId, { ...webhook });
  }

  async failRunningJobs(error: ErrorInfo) {
    for (const job of this.jobs.values()) {
      if (job.status === 'running') Object.assign(job, { status: 'failed', error, finishedAt: new Date().toISOString() });
    }
  }
}
