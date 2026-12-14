import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { ApiKeyCheck } from 'supertext-sdk/v1';
import { MAX_BODY_BYTES, RateLimiter } from './auth/limits.js';
import { newSessionEpoch, SESSION_COOKIE, SESSION_DAYS, Sessions, STATE_COOKIE, type SessionUser } from './auth/session.js';
import { apiBaseUrl, environmentOf, serverApiKey, SUPERTEXT_ENVIRONMENTS, usesClassicApi, type Config, type SupertextEnvironment } from './config.js';
import { authorizeUrl, exchangeCode, HubSpotClient, uninstallApp, type OAuthOptions } from './hubspot/client.js';
import { getDraft, getItem, isKind, KINDS, MAX_LISTED, summary, type Kind } from './hubspot/content.js';
import { TokenManager } from './hubspot/tokens.js';
import { errorInfo, LocalizedError, type ErrorInfo } from './i18n/error.js';
import { localeFromRequest, translator, type Translator } from './i18n/index.js';
import { Reporting } from './reporting.js';
import { defaultAccount, type Account, type Store } from './store/store.js';
import { SupertextClient } from './supertext/client.js';
import { exportItem, importFile, MAX_UPLOAD_BYTES, tooLarge, type ImportResult } from './translation/files.js';
import { Catalog, filterRows, ITEM_FILTERS, type ItemFilter } from './translation/catalog.js';
import { jobItemIds, MAX_BATCH, startJob, type JobDeps } from './translation/jobs.js';
import { checkReview, handleWebhook, placeReview, quoteReview, type ReviewDeps, unavailableLanguages } from './translation/reviews.js';
import { hubspotCode, isLanguage, languageName, resolvedTarget, supertextCodeOf, supertextSource } from './translation/languages.js';
import { ConnectPage } from './views/connect.js';
import { JobPanel } from './views/job.js';
import { appUrl, type PageContext } from './views/layout.js';
import { KeyCheckMessage, keyCheckText, SettingsPage } from './views/settings.js';
import { ImportPage } from './views/import.js';
import { TranslatePage } from './views/translate.js';
import { IMAGE_FILTERS, ImagesPage, type ImageFilter, type ImageRow } from './views/images.js';
import { imageAt } from './translation/images.js';
import { HISTORY_OUTCOMES, HistoryPage, JobPage, type HistoryOutcome } from './views/history.js';
import { LINK_FILTERS, LinksPage, type LinkFilter, type LinkRow } from './views/links.js';
import { ContentLinks, LINK_TARGETS } from './translation/links.js';

type ItemRowList = NonNullable<Parameters<typeof TranslatePage>[0]['list']>;

export interface AppDeps {
  config: Config;
  store: Store;
  /** Injected for tests. */
  fetch?: typeof fetch;
  /** Called with each job's (and background report's) completion promise (tests wait on it). */
  onJob?: (done: Promise<unknown>) => void;
  /** Injected for tests (token expiry). */
  now?: () => number;
}

/** Items per page on the Translate page (as many as one batch takes). */
const PAGE_SIZE = 50;
/** The scope that lets the app write knowledge base articles (Service Hub Professional+). */
export const KB_SCOPE = 'cms.knowledge_base.articles.write';

/** The kinds an account can translate: the knowledge base only with its scopes. */
export const knowledgeBase = (account: Pick<Account, 'scopes'>): boolean => account.scopes.includes(KB_SCOPE);

/** The kinds links can point to for an account (the knowledge base only with its scopes). */
const linkKinds = (account: Account) => LINK_TARGETS.filter((kind) => kind !== 'kb-article' || knowledgeBase(account));

/** Everything the routes share. */
export function services(deps: AppDeps) {
  const { config } = deps;
  const oauth: OAuthOptions = {
    appBase: config.hubspotAppBase,
    apiBase: config.hubspotApiBase,
    clientId: config.hubspotClientId,
    clientSecret: config.hubspotClientSecret,
    redirectUri: `${config.appUrl}/oauth/callback`,
    scopes: config.hubspotScopes,
    optionalScopes: config.hubspotOptionalScopes,
    fetch: deps.fetch,
  };
  const tokens = new TokenManager(deps.store, oauth, deps.now);
  const hubspot = (account: Account) =>
    new HubSpotClient({ apiBase: config.hubspotApiBase, tokens: tokens.source(account), fetch: deps.fetch });
  const supertext = (account: Account) =>
    new SupertextClient({
      apiKey: account.apiKey || serverApiKey(config, account.accountId, usesClassicApi(config, account)),
      classic: usesClassicApi(config, account),
      endpoint: apiBaseUrl(config, true, environmentOf(account)),
      endpointV2: apiBaseUrl(config, false, environmentOf(account)),
      // Languages with Translation review on go through the review service (see SupertextClient.forReview).
      // It forwards to the live API only, so staging and testing translate directly.
      reviewEndpoint: environmentOf(account) === 'live' ? config.reviewUrl : '',
      fetch: deps.fetch,
    });
  const reporting = new Reporting({ config, store: deps.store, fetch: deps.fetch, onTask: deps.onJob });
  const catalog = new Catalog(deps.now);
  const jobDeps: JobDeps = {
    store: deps.store,
    hubspot,
    supertext,
    // New versions: the Translate page's list is loaded again.
    onChanged: (accountId, kind) => catalog.forget(accountId, kind),
    onAuthenticationFailed: (account, status) => void reporting.inBackground(account, 'authenticationFailed', status),
  };
  const reviewDeps: ReviewDeps = { store: deps.store, hubspot, supertext, appUrl: config.appUrl, now: deps.now };
  return { oauth, tokens, hubspot, supertext, jobDeps, reviewDeps, reporting, catalog };
}

/**
 * Only the app's own scripts, styles and fonts; images also from HTTPS addresses (the thumbnails
 * of Links/Images show the account's own images) and data: (CSS icons). No inline scripts, no
 * plugins, no other <base>, forms only to the app, and never inside a frame.
 */
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';
/** Where browsers report what the policy blocked: Supertext Plugin Health. */
/** RFC 9116 security contact (/.well-known/security.txt). */
export function securityTxt(appUrl: string): string {
  return [
    'Contact: https://github.com/Supertext/HubSpot-Supertext-Translation/security/advisories/new',
    'Contact: mailto:support@supertext.com',
    'Expires: 2027-11-28T00:00:00.000Z',
    'Preferred-Languages: en, de, fr, it',
    'Policy: https://github.com/Supertext/HubSpot-Supertext-Translation/blob/main/SECURITY.md',
    ...(appUrl ? [`Canonical: ${appUrl}/.well-known/security.txt`] : []),
    '',
  ].join('\n');
}

export const CSP_REPORT_URL = 'https://pluginhealth.supertext.com/api/v1/csp-report';

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' https: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Violations go to Plugin Health's collector (CSP reports page; its developer guide → CSP reports).
  `report-uri ${CSP_REPORT_URL}`,
  'report-to csp',
].join('; ');

/**
 * `built`: the services to use, for a caller that needs them too (server.ts: the install check's
 * TokenManager). Building a second graph would give two TokenManagers with their own in-flight
 * refreshes, which can refresh the same account twice at once.
 */
export function createApp(deps: AppDeps, built: ReturnType<typeof services> = services(deps)) {
  const { config, store } = deps;
  const app = new Hono();
  const sessions = new Sessions(config.sessionSecret || config.hubspotClientSecret || 'local-development-only');
  const { oauth, hubspot, jobDeps, reviewDeps, reporting, catalog } = built;
  /** Back-end requests that run the app's code: the reporter notices upgrades and changed keys (in the background). */
  const onRequest = (account: Account) => void reporting.inBackground(account, 'onRequest');
  const hasKey = (account: Account) => Boolean(account.apiKey || serverApiKey(config, account.accountId, usesClassicApi(config, account)));
  const secure = config.appUrl.startsWith('https://');
  // Over HTTPS the cookie names carry the browser-enforced prefixes (OWASP ASVS V3.3.1): __Host- (Secure,
  // Path=/, no Domain) for the session and language cookies, __Secure- for the OAuth state cookie (Path=/oauth).
  const sessionCookieName = secure ? `__Host-${SESSION_COOKIE}` : SESSION_COOKIE;
  const stateCookieName = secure ? `__Secure-${STATE_COOKIE}` : STATE_COOKIE;
  const localeCookieName = secure ? '__Host-st_locale' : 'st_locale';
  const configured = Boolean(config.hubspotClientId && config.hubspotClientSecret);
  /** The session cookie's flags, also when it is deleted (Log out, Disconnect, an ended session). */
  const sessionCookieOptions = { path: '/', httpOnly: true, sameSite: 'Lax', secure } as const;
  /** The OAuth state (only for /oauth) and the interface language: the page's script reads neither. */
  const stateCookieOptions = { path: '/oauth', httpOnly: true, sameSite: 'Lax', secure } as const;
  const localeCookieOptions = { path: '/', httpOnly: true, sameSite: 'Lax', secure } as const;
  /**
   * Before 1.6 the language cookie was the plain `st_locale`, which a browser keeps alongside
   * `__Host-st_locale` (same path) and sends first. Deleting the prefixed one would leave the old
   * value in charge for ever, so every write of the language also drops the cookie from before.
   */
  const dropLegacyLocaleCookie = (c: Context) => {
    if (secure) deleteCookie(c, 'st_locale', localeCookieOptions);
  };
  // Links into HubSpot's editor go to app.hubspot.com, also when the install page is a stand-in.
  const editorBase = /^https:\/\/app(-[a-z0-9]+)?\.hubspot\.com$/.test(config.hubspotAppBase) ? config.hubspotAppBase : 'https://app.hubspot.com';

  app.use('*', async (c, next) => {
    await next();
    c.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    c.header('Reporting-Endpoints', `csp="${CSP_REPORT_URL}"`);
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('X-Content-Type-Options', 'nosniff');
    // The app needs no camera, microphone, location or other browser features.
    c.header('Permissions-Policy', PERMISSIONS_POLICY);
    // Browsers that saw the app over HTTPS never use plain HTTP for it again (for a year).
    if (secure) c.header('Strict-Transport-Security', 'max-age=31536000');
    // Pages show the account's live state: never from a cache (static files set their own, see
    // server.ts; a route that sets its own, like security.txt, keeps it).
    if (!c.req.path.startsWith('/static/') && !c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-cache, private');
  });

  // Request bodies: 1 MB, except the import (its own limit, MAX_UPLOAD_BYTES).
  app.use('*', async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.path === '/import') return next();
    const length = Number(c.req.header('content-length') ?? 0);
    if (length > MAX_BODY_BYTES) return c.text('Request too large', 413);
    return bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.text('Request too large', 413) })(c, next);
  });

  // ?lang=de switches the interface language and remembers it.
  app.use('*', async (c, next) => {
    const lang = c.req.query('lang');
    if (lang && /^(en|de|fr|it)$/.test(lang)) {
      setCookie(c, localeCookieName, lang, { ...localeCookieOptions, maxAge: 365 * 86400 });
      dropLegacyLocaleCookie(c);
    } else if (secure) {
      // First request after the update: keep the language this browser chose before, under the new name.
      const legacy = getCookie(c, 'st_locale');
      if (legacy) {
        if (/^(en|de|fr|it)$/.test(legacy) && !getCookie(c, localeCookieName)) {
          setCookie(c, localeCookieName, legacy, { ...localeCookieOptions, maxAge: 365 * 86400 });
        }
        dropLegacyLocaleCookie(c);
      }
    }
    await next();
  });

  const tr = (c: Context): Translator => translator(localeFromRequest(c.req.raw));

  /** The connected account of this browser, if any. */
  const current = async (c: Context): Promise<{ account: Account; cookie: string; user: SessionUser } | undefined> => {
    const cookie = getCookie(c, sessionCookieName);
    const session = sessions.read(cookie);
    if (!session || !cookie) return undefined;
    const account = await store.getAccount(session.accountId);
    // Disconnect deletes the account and its epoch: earlier sessions end, also after connecting again.
    if (!account || !account.refreshToken || !account.sessionEpoch || account.sessionEpoch !== session.epoch) return undefined;
    return { account, cookie, user: { userId: session.userId, user: session.user } };
  };

  const pageContext = (t: Translator, page: PageContext['page'], session?: { account: Account; cookie: string; user?: SessionUser }): PageContext => ({
    t,
    page,
    csrf: session ? sessions.csrf(session.cookie) : '',
    accountName: session?.account.accountName || session?.account.accountId,
    userName: session?.user?.user || undefined,
    hasKey: session ? hasKey(session.account) : undefined,
  });

  // Per account: Test connection 10 times a minute, starting translations 30 times a minute,
  // and at most MAX_RUNNING_JOBS translations running at once.
  const keyChecks = new RateLimiter(10, 60_000, deps.now);
  const jobStarts = new RateLimiter(30, 60_000, deps.now);
  // Expert review prices come by themselves as the selection changes: their own, larger budget.
  const reviewQuotes = new RateLimiter(60, 60_000, deps.now);
  const tooMany = (c: Context) =>
    c.json({ error: { ...errorInfo(new LocalizedError('Too many requests. Please wait a minute.', 'tooManyRequests')), message: tr(c).t('error.tooManyRequests') } }, 429);

  /** API calls: a session and the CSRF token in a header (POST). */
  const apiSession = async (c: Context, write: boolean) => {
    const session = await current(c);
    if (!session) return c.json({ error: { message: 'Session expired', code: 'session' } satisfies ErrorInfo }, 401);
    if (write && !sessions.checkCsrf(session.cookie, c.req.header('x-csrf-token'))) {
      return c.json({ error: { message: 'Session expired', code: 'session' } satisfies ErrorInfo }, 403);
    }
    return session;
  };

  app.get('/health', (c) => c.text('ok'));
  // Where to report a vulnerability (RFC 9116). Refresh Expires every year (the monthly security check reminds).
  app.get('/.well-known/security.txt', (c) =>
    c.text(securityTxt(config.appUrl), 200, { 'Cache-Control': 'public, max-age=86400' }),
  );

  app.get('/', async (c) => {
    const t = tr(c);
    const session = await current(c);
    if (!session) {
      // A cookie that no longer works: the session ended (after SESSION_DAYS, or the account was disconnected).
      const ended = Boolean(getCookie(c, sessionCookieName));
      if (ended) deleteCookie(c, sessionCookieName, sessionCookieOptions);
      const notice = c.req.query('denied')
        ? 'denied'
        : c.req.query('disconnected')
          ? 'disconnected'
          : c.req.query('loggedOut')
            ? 'loggedOut'
            : ended
              ? 'sessionEnded'
              : undefined;
      const error = /^[a-zA-Z]{1,40}$/.test(c.req.query('error') ?? '') ? c.req.query('error') : undefined;
      return c.html(
        page(
          ConnectPage({
            ctx: pageContext(t, 'connect'),
            notice,
            configured,
            error: error ? { message: error, code: error } : undefined,
          }),
        ),
      );
    }
    const { account } = session;
    onRequest(account);
    const kinds = KINDS.filter((kind) => kind !== 'kb-article' || knowledgeBase(account));
    const requested = c.req.query('kind') ?? '';
    const kind: Kind = isKind(requested) ? requested : 'site-page';
    const kbMissing = kind === 'kb-article' && !knowledgeBase(account);
    const query = (c.req.query('q') ?? '').trim().slice(0, 100);
    const requestedFilter = c.req.query('show') as ItemFilter | undefined;
    const filter: ItemFilter = requestedFilter && ITEM_FILTERS.includes(requestedFilter) ? requestedFilter : 'all';
    let rows: ItemRowList | undefined;
    let error: ErrorInfo | undefined;
    if (account.targets.length > 0 && !kbMissing) {
      try {
        const list = await catalog.rows(hubspot(account), store, account, kind, c.req.query('refresh') === '1');
        const matching = filterRows(list.rows, account.targets, query, filter);
        const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
        const pageNumber = Math.min(pages, Math.max(1, Number.parseInt(c.req.query('page') ?? '1', 10) || 1));
        rows = {
          rows: matching.slice((pageNumber - 1) * PAGE_SIZE, pageNumber * PAGE_SIZE),
          matching: matching.length,
          total: list.rows.length,
          counts: Object.fromEntries(
            ITEM_FILTERS.map((each) => [each, filterRows(list.rows, account.targets, query, each).length]),
          ) as Record<ItemFilter, number>,
          complete: list.complete,
          page: pageNumber,
          pages,
        };
      } catch (caught) {
        console.error('Supertext: could not load the HubSpot content', caught);
        error = errorInfo(caught);
      }
    }
    const history = await store.recentJobs(account.accountId, 6);
    // `?job=`: the job that just finished (the page reloads with it), else the latest of this kind.
    const asked = /^[\w-]{1,64}$/.test(c.req.query('job') ?? '') ? await store.getJob(account.accountId, c.req.query('job')!) : undefined;
    const latest = asked ?? (await store.findJobs(account.accountId, { kind, limit: 1, offset: 0 })).jobs[0];
    // Checked: `?item=`, or the items of the job the page reloaded with (never just the latest job's).
    const selected = c.req.query('item') ? [c.req.query('item') as string] : asked?.kind === kind ? jobItemIds(asked) : [];
    return c.html(
      page(
        TranslatePage({
          ctx: pageContext(t, 'translate', session),
          account,
          hasKey: hasKey(account),
          classicApi: usesClassicApi(config, account),
          reviews: hasKey(account) && !usesClassicApi(config, account),
          kinds: kbMissing ? [...kinds, 'kb-article'] : kinds,
          kind,
          list: rows,
          query,
          filter,
          maxBatch: MAX_BATCH,
          maxListed: MAX_LISTED,
          selected,
          job: latest,
          history: history.filter((job) => job.id !== latest?.id).slice(0, 5),
          recentReviews: await store.reviews(account.accountId, 5),
          error,
          kbMissing,
          appBase: editorBase,
        }),
      ),
    );
  });

  // --- OAuth -----------------------------------------------------------------

  app.get('/oauth/start', (c) => {
    if (!configured) return c.redirect('/?error=notConfigured', 302);
    const { state, cookie } = sessions.state();
    setCookie(c, stateCookieName, cookie, { ...stateCookieOptions, maxAge: 600 });
    return c.redirect(authorizeUrl(oauth, state), 302);
  });

  app.get('/oauth/callback', async (c) => {
    const stateCookie = getCookie(c, stateCookieName);
    deleteCookie(c, stateCookieName, stateCookieOptions);
    if (c.req.query('error')) return c.redirect('/?denied=1', 302);
    const code = c.req.query('code');
    if (!code || !sessions.checkState(stateCookie, c.req.query('state'))) return c.redirect('/?error=session', 302);
    try {
      const { tokens, installation } = await exchangeCode(oauth, code);
      const existing = await store.getAccount(installation.portalId);
      const account: Account = {
        // New accounts start on the Classic API (the default until the platform API keeps links reliably).
        ...(existing ?? { ...defaultAccount(installation.portalId), classicApi: true }),
        accountName: installation.hubDomain,
        scopes: installation.scopes,
        sessionEpoch: existing?.sessionEpoch || newSessionEpoch(),
      };
      await store.saveAccount(account);
      await store.saveTokens(account.accountId, tokens);
      console.log(`Supertext: HubSpot account ${account.accountId} connected (HubSpot user ${installation.userId || '?'})`);
      const user: SessionUser = { userId: installation.userId, user: installation.user };
      setCookie(c, sessionCookieName, sessions.create(account.accountId, account.sessionEpoch!, user), {
        ...sessionCookieOptions,
        maxAge: SESSION_DAYS * 86400,
      });
      return c.redirect(account.targets.length > 0 ? '/' : '/settings', 302);
    } catch (error) {
      console.error('Supertext: OAuth failed', error);
      return c.redirect(`/?error=${encodeURIComponent(errorInfo(error).code ?? 'oauthFailed')}`, 302);
    }
  });

  // Log out: only this browser; the account stays connected for the others.
  app.post('/logout', async (c) => {
    const session = await current(c);
    const form = await c.req.parseBody();
    if (session && !sessions.checkCsrf(session.cookie, String(form.csrf ?? ''))) return c.redirect('/?error=session', 303);
    deleteCookie(c, sessionCookieName, sessionCookieOptions);
    // The browser forgets what it cached and stored for the app (OWASP ASVS V14.3.1); the language cookie stays.
    c.header('Clear-Site-Data', '"cache", "storage"');
    return c.redirect('/?loggedOut=1', 303);
  });

  app.post('/disconnect', async (c) => {
    const session = await current(c);
    const form = await c.req.parseBody();
    if (session && sessions.checkCsrf(session.cookie, String(form.csrf ?? ''))) {
      // Remove the app from HubSpot too (Connected apps); the data here is deleted either way.
      await uninstallApp(hubspot(session.account)).catch((error) =>
        console.warn('Supertext: HubSpot account %s: uninstall in HubSpot failed:', session.account.accountId, error instanceof Error ? error.message : error),
      );
      await store.deleteAccount(session.account.accountId);
      console.log(`Supertext: HubSpot account ${session.account.accountId} disconnected; its data was deleted.`);
    }
    deleteCookie(c, sessionCookieName, sessionCookieOptions);
    // The browser forgets what it cached and stored for the app (OWASP ASVS V14.3.1); the language cookie stays.
    c.header('Clear-Site-Data', '"cache", "storage"');
    return c.redirect('/?disconnected=1', 303);
  });

  // --- Jobs --------------------------------------------------------------------

  app.post('/api/jobs', async (c) => {
    const session = await apiSession(c, true);
    if (session instanceof Response) return session;
    const { account } = session;
    const body = (await c.req.json().catch(() => ({}))) as {
      kind?: string;
      itemId?: string;
      itemIds?: string[];
      languages?: string[];
      overwrite?: boolean;
    };
    const languages = (body.languages ?? []).filter((code) => typeof code === 'string' && account.targets.includes(code));
    const kind = typeof body.kind === 'string' && isKind(body.kind) ? body.kind : undefined;
    // `itemIds` (a batch), or `itemId` (one item, as before 1.4).
    const requested = Array.isArray(body.itemIds) ? body.itemIds : body.itemId !== undefined ? [body.itemId] : [];
    // Refuse an ID that isn't one; duplicates are dropped (JobRequest.itemIds), not an error.
    const valid = requested.filter((id): id is string => typeof id === 'string' && /^[\w-]{1,40}$/.test(id));
    const itemIds = [...new Set(valid)];
    if (!kind || itemIds.length === 0 || valid.length !== requested.length || languages.length === 0) {
      return c.json({ error: { message: 'Select an item and at least one language.', code: 'select' } }, 400);
    }
    if (itemIds.length > MAX_BATCH) {
      return c.json({ error: errorInfo(new LocalizedError(`Select at most ${MAX_BATCH} items.`, 'tooMany', { max: MAX_BATCH })) }, 400);
    }
    if (kind === 'kb-article' && !knowledgeBase(account)) {
      return c.json({ error: { message: 'The knowledge base is not connected.', code: 'hubspotForbidden' } }, 400);
    }
    if (!hasKey(account)) {
      return c.json({ error: errorInfo(new LocalizedError('No Supertext API key configured.', 'noApiKey')) }, 400);
    }
    if (!jobStarts.take(account.accountId)) return tooMany(c);
    onRequest(account);
    const started = await startJob(jobDeps, {
      accountId: account.accountId,
      kind,
      itemIds,
      languages,
      overwrite: Boolean(body.overwrite),
      startedBy: session.user.user || (session.user.userId ? `#${session.user.userId}` : undefined),
    }).catch((error: unknown) => (error instanceof LocalizedError && error.code === 'tooManyRequests' ? null : Promise.reject(error)));
    if (!started) return tooMany(c);
    const { job, done } = started;
    deps.onJob?.(done);
    return c.json({ id: job.id });
  });

  // --- Reviewed translation (platform API) -------------------------------------------

  /** Who is ordering: the HubSpot login of the session. */
  const sessionUser = (user: SessionUser) => user.user || (user.userId ? `#${user.userId}` : '');

  /**
   * What a price leaves out, one line each: the languages without expert review together
   * ("Expert review is not available yet for: Dutch, Spanish."), then each item with the language
   * it was left out for ("About us → German (Switzerland): …").
   */
  const reviewSkipped = (t: ReturnType<typeof tr>, skipped: { name: string; reason: string; language?: boolean; target?: string }[]): string[] => {
    const languages = skipped.filter((s) => s.language).map((s) => languageName(s.name, t.locale));
    return [
      ...(languages.length > 0 ? [t.t('review.unavailableFor', { languages: languages.join(', ') })] : []),
      ...skipped
        .filter((s) => !s.language)
        .map((s) =>
          t.t('review.skipped', {
            name: s.target ? `${s.name} → ${languageName(s.target, t.locale)}` : s.name,
            reason: t.error({ code: s.reason, message: s.reason }),
          }),
        ),
    ];
  };

  /** The chosen languages without expert review yet (`GET /features`), before any item is chosen. */
  app.post('/api/reviews/availability', async (c) => {
    const session = await apiSession(c, true);
    if (session instanceof Response) return session;
    const { account } = session;
    const body = (await c.req.json().catch(() => ({}))) as { languages?: unknown; sources?: unknown };
    const languages = Array.isArray(body.languages) ? body.languages.filter((code): code is string => typeof code === 'string' && account.targets.includes(code)) : [];
    const sources = Array.isArray(body.sources)
      ? body.sources.filter((code): code is string => typeof code === 'string' && /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*$/.test(code)).slice(0, 20)
      : [];
    if (languages.length === 0 || !hasKey(account)) return c.json({ unavailable: [], all: false, message: '' });
    if (!reviewQuotes.take(account.accountId)) return tooMany(c);
    const t = tr(c);
    const unavailable = await unavailableLanguages(reviewDeps, account, languages, sources);
    const all = unavailable.length > 0 && unavailable.length === new Set(languages).size;
    const message = all
      ? t.error({ code: 'reviewUnavailable', message: 'Expert review is not available yet for this language combination.' })
      : unavailable.length > 0
        ? t.t('review.unavailableFor', { languages: unavailable.map((code) => languageName(code, t.locale)).join(', ') })
        : '';
    return c.json({ unavailable, all, message });
  });

  app.post('/api/reviews/quote', async (c) => {
    const session = await apiSession(c, true);
    if (session instanceof Response) return session;
    const { account } = session;
    const body = (await c.req.json().catch(() => ({}))) as { kind?: string; itemIds?: unknown; languages?: unknown; briefing?: unknown; optimise?: unknown };
    const kind = typeof body.kind === 'string' && isKind(body.kind) ? body.kind : undefined;
    const itemIds = Array.isArray(body.itemIds) ? body.itemIds.filter((id): id is string => typeof id === 'string' && /^[\w-]{1,40}$/.test(id)) : [];
    const languages = Array.isArray(body.languages) ? body.languages.filter((code): code is string => typeof code === 'string' && account.targets.includes(code)) : [];
    if (!kind || itemIds.length === 0 || languages.length === 0) {
      return c.json({ error: { message: 'Select an item and at least one language.', code: 'select' } }, 400);
    }
    if (kind === 'kb-article' && !knowledgeBase(account)) {
      return c.json({ error: { message: 'The knowledge base is not connected.', code: 'hubspotForbidden' } }, 400);
    }
    if (!hasKey(account)) return c.json({ error: errorInfo(new LocalizedError('No Supertext API key configured.', 'noApiKey')) }, 400);
    if (!reviewQuotes.take(account.accountId)) return tooMany(c);
    onRequest(account);
    const t = tr(c);
    const optimise = body.optimise === true || (typeof body.briefing === 'string' && body.briefing.trim() !== '');
    try {
      const quote = await quoteReview(reviewDeps, account, {
        kind,
        itemIds,
        languages,
        briefing: typeof body.briefing === 'string' ? body.briefing : undefined,
        optimise,
        user: sessionUser(session.user),
      });
      const price = new Intl.NumberFormat(t.locale, { style: 'currency', currency: quote.currency || 'CHF' }).format(quote.price);
      const due = new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(quote.due));
      return c.json({
        token: quote.token,
        summary: t.t('review.price', { price, words: String(quote.words), service: t.t(optimise ? 'review.serviceOptimised' : 'review.serviceExpert'), due }),
        orderLabel: t.t('review.order', { price }),
        skipped: reviewSkipped(t, quote.skipped),
      });
    } catch (error) {
      const info = errorInfo(error);
      return c.json({ error: { ...info, message: t.error(info) } }, 400);
    }
  });

  app.post('/api/reviews', async (c) => {
    const session = await apiSession(c, true);
    if (session instanceof Response) return session;
    const { account } = session;
    const body = (await c.req.json().catch(() => ({}))) as { token?: unknown; briefing?: unknown };
    const t = tr(c);
    try {
      const { reviews, errors } = await placeReview(
        reviewDeps,
        account,
        typeof body.token === 'string' ? body.token : '',
        sessionUser(session.user),
        typeof body.briefing === 'string' ? body.briefing : undefined,
      );
      return c.json({
        ordered: reviews.length,
        message: reviews.length > 0 ? t.t('review.orderedMessage') : '',
        errors: errors.map((e) => t.error(e)),
      });
    } catch (error) {
      const info = errorInfo(error);
      return c.json({ error: { ...info, message: t.error(info) } }, 400);
    }
  });

  // Supertext's webhook: a reviewed translation was delivered (or failed). Signed per account.
  app.post('/webhooks/reviews/:accountId', async (c) => {
    const accountId = c.req.param('accountId');
    if (!/^\d{1,20}$/.test(accountId)) return c.text('Not found', 404);
    const raw = await c.req.text();
    const status = await handleWebhook(reviewDeps, accountId, c.req.raw.headers, raw, (account, review) => {
      const done = checkReview(reviewDeps, account, review).catch((error: unknown) => {
        console.error('Supertext: reviewed translation not written', error instanceof Error ? error.message : error);
      });
      deps.onJob?.(done);
      return done;
    });
    return c.text(status === 200 ? 'ok' : 'no', status as 200 | 401 | 404);
  });

  // History → Update status: checks every open reviewed translation (no webhook, or a missed call).
  app.post('/reviews/check', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 303);
    const form = await c.req.parseBody();
    if (!sessions.checkCsrf(session.cookie, String(form.csrf ?? ''))) return c.redirect('/?error=session', 303);
    let failed = false;
    for (const review of await store.reviews(session.account.accountId, 200)) {
      if (review.status !== 'ordered') continue;
      await checkReview(reviewDeps, session.account, review).catch(() => {
        failed = true;
      });
    }
    return c.redirect(appUrl('/history', { reviews: failed ? 'error' : 'checked' }) + '#reviews', 303);
  });

  app.get('/api/jobs/:id', async (c) => {
    const session = await apiSession(c, false);
    if (session instanceof Response) return session;
    const job = await store.getJob(session.account.accountId, c.req.param('id'));
    if (!job) return c.json({ error: { message: 'Not found', code: 'notFound' } }, 404);
    const html = (await JobPanel({ t: tr(c), job, portalId: session.account.accountId, appBase: editorBase })).toString();
    return c.json({ status: job.status, html });
  });

  app.post('/api/test', async (c) => {
    const session = await apiSession(c, true);
    if (session instanceof Response) return session;
    const t = tr(c);
    if (!keyChecks.take(session.account.accountId)) return c.json({ ok: false, message: t.t('error.tooManyRequests') }, 429);
    const body = (await c.req.json().catch(() => ({}))) as { apiKey?: string; classicApi?: boolean; environment?: string };
    const typed = body.apiKey?.trim() ?? '';
    const saved = reporting.apiKey(session.account);
    const savedClassic = usesClassicApi(config, session.account);
    // The checkbox as it is on the page (it may not be saved yet).
    const classic = typeof body.classicApi === 'boolean' ? body.classicApi : savedClassic;
    // The environment as it is on the page, too.
    const savedEnvironment = environmentOf(session.account);
    const environment = body.environment === undefined ? savedEnvironment : environmentOf({ environment: body.environment });
    let check: ApiKeyCheck | null;
    if ((!typed || typed === saved) && classic === savedClassic && environment === savedEnvironment) {
      // The saved key: the same check as after saving, stored and reported when its status changed.
      check = (await reporting.run(session.account, 'testConnection'))?.check ?? null;
    } else {
      // A key typed (or the Classic API or environment changed) but not saved yet: only checked, nothing stored or reported.
      const key = typed || session.account.apiKey || serverApiKey(config, session.account.accountId, classic);
      check = key
        ? await new SupertextClient({
            apiKey: key,
            classic,
            endpoint: apiBaseUrl(config, true, environment),
            endpointV2: apiBaseUrl(config, false, environment),
            fetch: deps.fetch,
          })
            .checkApiKey()
            .catch(() => null)
        : { status: 'missing', checkedAt: new Date().toISOString().slice(0, 19) + 'Z', httpStatus: null, errorCode: null, fingerprint: '' };
    }
    if (!check) return c.json({ ok: false, message: t.t('keyCheck.error', { status: '?' }) });
    return c.json({
      ok: check.status === 'ok',
      message: keyCheckText(t, check, classic),
      html: (await KeyCheckMessage({ t, check, classic })).toString(),
    });
  });

  // --- Translation files ------------------------------------------------------

  // Export for translation (from the Translate page): the item's texts as XLIFF 1.2 or HTML. No API key needed.
  app.post('/api/export', async (c) => {
    const session = await apiSession(c, true);
    if (session instanceof Response) return session;
    const { account } = session;
    const body = (await c.req.json().catch(() => ({}))) as { kind?: string; itemId?: string; languages?: string[]; format?: string };
    const languages = (body.languages ?? []).filter((code) => typeof code === 'string' && account.targets.includes(code));
    const kind = typeof body.kind === 'string' && isKind(body.kind) ? body.kind : undefined;
    if (!kind || !body.itemId || typeof body.itemId !== 'string' || languages.length === 0) {
      return c.json({ error: { message: 'Select an item and at least one language.', code: 'select' } }, 400);
    }
    if (kind === 'kb-article' && !knowledgeBase(account)) {
      return c.json({ error: { message: 'The knowledge base is not connected.', code: 'hubspotForbidden' } }, 400);
    }
    try {
      const file = await exportItem(jobDeps, account, { kind, itemId: body.itemId, languages, format: body.format === 'html' ? 'html' : 'xliff' });
      return new Response(file.body, {
        headers: {
          'Content-Type': file.contentType,
          'Content-Disposition': `attachment; filename="${file.filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    } catch (error) {
      if (!(error instanceof LocalizedError)) console.error('Supertext: export failed', error);
      const t = tr(c);
      const info = errorInfo(error);
      return c.json({ error: { ...info, message: t.error(info) } }, 400);
    }
  });

  // Import translation: its own page (one file, at most 10 MB, read in memory and never stored).
  const importPage = (c: Context, session: { account: Account; cookie: string }, extra: { results?: ImportResult[]; error?: ErrorInfo } = {}) =>
    c.html(
      page(
        ImportPage({
          ctx: pageContext(tr(c), 'import', session),
          account: session.account,
          appBase: editorBase,
          ...extra,
        }),
      ),
      extra.error ? 400 : 200,
    );

  app.get('/import', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 302);
    onRequest(session.account);
    return importPage(c, session);
  });

  app.post('/import', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 303);
    try {
      const raw = await readLimited(c.req.raw, MAX_UPLOAD_BYTES + 64 * 1024);
      const form = await new Request(c.req.url, { method: 'POST', headers: { 'content-type': c.req.header('content-type') ?? '' }, body: raw }).formData();
      if (!sessions.checkCsrf(session.cookie, String(form.get('csrf') ?? ''))) return c.redirect('/?error=session', 303);
      const file = form.get('file');
      if (!file || typeof file === 'string' || file.size === 0) {
        throw new LocalizedError('Choose a file.', 'fileMissing');
      }
      if (file.size > MAX_UPLOAD_BYTES) throw tooLarge();
      const results = await importFile(jobDeps, session.account, {
        content: await file.text(),
        includeChanged: form.get('includeChanged') === '1',
        overwrite: form.get('overwrite') === '1',
      });
      // The Translate page's list caches the versions each item has: an import changes them.
      for (const kind of new Set(results.map((r) => r.kind).filter((kind): kind is Kind => Boolean(kind)))) {
        catalog.forget(session.account.accountId, kind);
      }
      return importPage(c, session, { results });
    } catch (error) {
      if (!(error instanceof LocalizedError)) console.error('Supertext: import failed', error);
      return importPage(c, session, { error: errorInfo(error) });
    }
  });

  // --- Links between translations (Settings → Translation) ------------------------

  /** Link helper for a page request (all kinds the account can read, whatever the setting). */
  const linkHelper = (account: Account) => new ContentLinks(hubspot(account), store, account.accountId, linkKinds(account));
  const PER_PAGE = 50;
  /** For the settings page: how many links there are, and how many wait. */
  const linkCounts = async (accountId: string) => {
    const all = await store.allLinks(accountId);
    return { all: all.length, waiting: all.filter((l) => l.status === 'waiting').length };
  };

  // History: every translation of the account, 50 per page, by kind and outcome.
  app.get('/history', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 302);
    const t = tr(c);
    const { account } = session;
    const requested = c.req.query('kind') ?? '';
    const kind = isKind(requested) ? requested : undefined;
    const outcomeQuery = c.req.query('outcome') as HistoryOutcome | undefined;
    const outcome: HistoryOutcome = outcomeQuery && HISTORY_OUTCOMES.includes(outcomeQuery) ? outcomeQuery : 'all';
    const query = { kind, outcome: outcome === 'all' ? undefined : outcome };
    const first = await store.findJobs(account.accountId, { ...query, limit: 0, offset: 0 });
    const pages = Math.max(1, Math.ceil(first.total / PER_PAGE));
    const pageNumber = Math.min(pages, Math.max(1, Number.parseInt(c.req.query('page') ?? '1', 10) || 1));
    const { jobs, total } = await store.findJobs(account.accountId, { ...query, limit: PER_PAGE, offset: (pageNumber - 1) * PER_PAGE });
    const reviews = await store.reviews(account.accountId, 50);
    // Reviewed translations: shown with the platform API, or once there are any.
    const reviewsShown = reviews.length > 0 || (hasKey(account) && !usesClassicApi(config, account));
    const reviewsFlag = c.req.query('reviews');
    return c.html(
      page(
        HistoryPage({
          ctx: pageContext(t, 'history', session),
          kinds: KINDS.filter((k) => k !== 'kb-article' || knowledgeBase(account)),
          kind,
          outcome,
          jobs,
          total,
          page: pageNumber,
          pages,
          reviews: reviewsShown ? reviews : undefined,
          reviewsChecked: reviewsFlag === 'checked' || reviewsFlag === 'error' ? reviewsFlag : undefined,
        }),
      ),
    );
  });

  app.get('/history/:id', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 302);
    const job = await store.getJob(session.account.accountId, c.req.param('id'));
    if (!job) return c.redirect('/history', 302);
    return c.html(page(JobPage({ ctx: pageContext(tr(c), 'history', session), account: session.account, job, appBase: editorBase })));
  });

  app.get('/links', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 302);
    const t = tr(c);
    const all = await store.allLinks(session.account.accountId);
    const status = c.req.query('status');
    const filter: LinkFilter = LINK_FILTERS.includes(status as LinkFilter) ? (status as LinkFilter) : 'all';
    const counts = Object.fromEntries(LINK_FILTERS.map((f) => [f, f === 'all' ? all.length : all.filter((l) => l.status === f).length])) as Record<LinkFilter, number>;
    const filtered = filter === 'all' ? all : all.filter((l) => l.status === filter);
    const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
    const pageNumber = Math.min(pages, Math.max(1, Number(c.req.query('page')) || 1));
    const shown = filtered.slice((pageNumber - 1) * PER_PAGE, pageNumber * PER_PAGE);
    let rows: LinkRow[] = shown;
    if (shown.length) {
      try {
        const links = linkHelper(session.account);
        rows = [];
        for (const l of shown) rows.push({ ...l, item: await links.describe(l.kind, l.itemId, true), target: await links.describe(l.targetKind, l.targetId) });
      } catch (error) {
        console.warn('Links: items not read:', error instanceof Error ? error.message : error);
        rows = shown;
      }
    }
    const updated = c.req.query('updated');
    return c.html(
      page(
        LinksPage({
          ctx: pageContext(t, 'links', session),
          account: session.account,
          appBase: editorBase,
          rows,
          filter,
          counts,
          page: pageNumber,
          pages,
          updated: updated !== undefined && /^\d+$/.test(updated) ? Number(updated) : undefined,
          changed: c.req.query('changed') === '1',
          imageCount: (await store.allImages(session.account.accountId)).reduce((sum, v) => sum + v.images.length, 0),
        }),
      ),
    );
  });

  // Images in translations (Links/Images → Images).
  app.get('/images', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 302);
    const t = tr(c);
    const { account } = session;
    const all: ImageRow[] = (await store.allImages(account.accountId)).flatMap((version) =>
      version.images.map((image) => ({ kind: version.kind, itemId: version.itemId, language: version.language, ...image })),
    );
    const status = c.req.query('status');
    const filter: ImageFilter = IMAGE_FILTERS.includes(status as ImageFilter) ? (status as ImageFilter) : 'all';
    const counts = Object.fromEntries(IMAGE_FILTERS.map((f) => [f, f === 'all' ? all.length : all.filter((i) => i.status === f).length])) as Record<ImageFilter, number>;
    // To check first, then by language and item.
    const order = { check: 0, own: 1, same: 2 } as const;
    const filtered = (filter === 'all' ? all : all.filter((i) => i.status === filter)).sort(
      (a, b) => order[a.status] - order[b.status] || a.language.localeCompare(b.language) || a.itemId.localeCompare(b.itemId),
    );
    const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
    const pageNumber = Math.min(pages, Math.max(1, Number(c.req.query('page')) || 1));
    const rows = filtered.slice((pageNumber - 1) * PER_PAGE, pageNumber * PER_PAGE);
    // The versions' titles: two reads per version shown (up to PER_PAGE of them), a few at a time.
    // Not all at once: a translation running in the background needs the account's HubSpot rate limit too.
    const TITLE_READERS = 6;
    const titles = new Map<string, string | undefined>();
    const client = hubspot(account);
    const pending = new Map<string, { kind: Kind; itemId: string }>();
    for (const row of rows) pending.set(`${row.kind}:${row.itemId}`, { kind: row.kind, itemId: row.itemId });
    const queue = [...pending];
    await Promise.all(
      Array.from({ length: Math.min(TITLE_READERS, queue.length) }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const [key, { kind, itemId }] = next;
          try {
            // The draft's name: the translated one, also before the version is published.
            const item = await getItem(client, kind, itemId);
            titles.set(key, item ? summary(kind, await getDraft(client, kind, itemId)).name : undefined);
          } catch (error) {
            console.warn('Images: item not read:', error instanceof Error ? error.message : error);
            titles.set(key, itemId);
          }
        }
      }),
    );
    return c.html(
      page(
        ImagesPage({
          ctx: pageContext(t, 'links', session),
          account,
          appBase: editorBase,
          rows: rows.map((row) => ({ ...row, title: titles.get(`${row.kind}:${row.itemId}`) })),
          filter,
          counts,
          linkCount: (await store.allLinks(account.accountId)).length,
          page: pageNumber,
          pages,
          checked: c.req.query('checked') === '1',
        }),
      ),
    );
  });

  // "Mark as checked": the image now in the version's draft decides between "same" and "own".
  app.post('/images/checked', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 303);
    const form = await c.req.parseBody();
    if (!sessions.checkCsrf(session.cookie, String(form.csrf ?? ''))) return c.redirect('/?error=session', 303);
    const { account } = session;
    const kind = String(form.kind ?? '');
    const itemId = String(form.itemId ?? '');
    const slot = String(form.slot ?? '');
    const back = IMAGE_FILTERS.includes(String(form.status ?? '') as ImageFilter) && form.status !== 'all' ? `&status=${String(form.status)}` : '';
    if (!isKind(kind)) return c.redirect('/images', 303);
    const version = (await store.allImages(account.accountId)).find((v) => v.kind === kind && v.itemId === itemId);
    const image = version?.images.find((i) => i.slot === slot);
    if (!version || !image) return c.redirect('/images', 303);
    let now = image.src;
    try {
      now = imageAt(await getDraft(hubspot(account), kind, itemId), slot) ?? image.src;
    } catch (error) {
      console.warn('Images: draft not read:', error instanceof Error ? error.message : error);
    }
    Object.assign(image, { src: now, status: now === image.originalSrc ? 'same' : 'own', reason: undefined });
    await store.saveImages(account.accountId, version);
    return c.redirect(`/images?checked=1${back}`, 303);
  });

  app.post('/links/keep', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 303);
    const form = await c.req.parseBody();
    if (!sessions.checkCsrf(session.cookie, String(form.csrf ?? ''))) return c.redirect('/?error=session', 303);
    const kind = String(form.kind ?? '');
    const targetKind = String(form.targetKind ?? '');
    if (isKind(kind) && isKind(targetKind)) {
      await store.setKept(session.account.accountId, kind, String(form.itemId ?? ''), targetKind, String(form.targetId ?? ''), form.keep === '1');
    }
    const status = String(form.status ?? '');
    return c.redirect(appUrl('/links', { status: LINK_FILTERS.includes(status as LinkFilter) && status !== 'all' ? status : undefined, changed: '1' }), 303);
  });

  app.post('/links/update', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 303);
    const form = await c.req.parseBody();
    if (!sessions.checkCsrf(session.cookie, String(form.csrf ?? ''))) return c.redirect('/?error=session', 303);
    if (!session.account.translateLinks) return c.redirect('/links', 303);
    const links = linkHelper(session.account);
    const seen = new Set<string>();
    let updated = 0;
    for (const l of await store.allLinks(session.account.accountId)) {
      if (l.status !== 'waiting' || seen.has(`${l.kind}:${l.itemId}`)) continue;
      seen.add(`${l.kind}:${l.itemId}`);
      try {
        if ((await links.recheck(l.kind, l.itemId, l.language)) === 'updated') updated++;
      } catch (error) {
        console.warn('Links of %s %s not updated:', l.kind, l.itemId, error instanceof Error ? error.message : error);
      }
    }
    return c.redirect(`/links?updated=${updated}`, 303);
  });

  // --- Settings ----------------------------------------------------------------

  app.get('/settings', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 302);
    const t = tr(c);
    onRequest(session.account);
    return c.html(
      page(
        SettingsPage({
          ctx: pageContext(t, 'settings', session),
          account: session.account,
          serverKey: Boolean(serverApiKey(config, session.account.accountId, usesClassicApi(config, session.account))),
          classicApi: usesClassicApi(config, session.account),
          reportsEnabled: reporting.enabled(session.account),
          reportsFixed: reporting.fixedByEnvironment,
          saved: c.req.query('saved') === '1',
          configResult: (['sent', 'off', 'failed'] as const).find((r) => r === c.req.query('config')),
          invalidCodes: c.req.query('invalid') || undefined,
          knowledgeBase: knowledgeBase(session.account),
          links: await linkCounts(session.account.accountId),
          review: config.reviewUrl !== '',
          uiLanguage: (() => {
            const chosen = getCookie(c, localeCookieName) ?? '';
            return /^(en|de|fr|it)$/.test(chosen) ? (chosen as 'en' | 'de' | 'fr' | 'it') : 'auto';
          })(),
        }),
      ),
    );
  });

  app.post('/settings', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 303);
    const form = await c.req.parseBody({ all: true });
    const field = (name: string) => {
      const value = form[name];
      return String(Array.isArray(value) ? value[0] : (value ?? ''));
    };
    if (!sessions.checkCsrf(session.cookie, field('csrf'))) return c.redirect('/?error=session', 303);
    const account = { ...session.account };

    const apiKey = field('apiKey').trim();
    account.classicApi = field('classicApi') === '1';
    if ((SUPERTEXT_ENVIRONMENTS as readonly string[]).includes(field('environment'))) account.environment = field('environment') as SupertextEnvironment;
    // Removing the key also removes one that can't be decrypted (saveAccount keeps that otherwise).
    if (field('removeKey') === '1') {
      account.apiKey = '';
      account.apiKeyUnreadable = false;
    }
    if (apiKey) account.apiKey = apiKey;
    const tone = field('tone');
    account.tone = tone === 'more' || tone === 'less' ? tone : 'default';
    account.translateUrls = field('translateUrls') === '1';
    account.translateLinks = field('translateLinks') === '1';
    account.publishTranslations = field('publishTranslations') === '1';
    const source = field('sourceLanguage');
    account.sourceLanguage = isLanguage(source) ? source : '';
    const chosen = form.target === undefined ? [] : Array.isArray(form.target) ? form.target : [form.target];
    account.targets = [...new Set(chosen.map(String))].filter((code) => isLanguage(code) && code !== account.sourceLanguage);
    const invalid: string[] = [];
    const codes: Record<string, string> = {};
    for (const [name, value] of Object.entries(form)) {
      if (!name.startsWith('code:')) continue;
      const code = String(Array.isArray(value) ? value[0] : value).trim();
      if (!code) continue;
      const language = name.slice(5);
      const exact = supertextCodeOf(code);
      if (isLanguage(language) && exact) codes[language] = exact;
      else invalid.push(code);
    }
    account.languageCodes = codes;
    // Translation review per language (the column is only shown while a review service is set).
    if (config.reviewUrl) {
      const review = form.review === undefined ? [] : Array.isArray(form.review) ? form.review : [form.review];
      account.reviewLanguages = [...new Set(review.map(String))].filter(isLanguage);
    }
    if (!reporting.fixedByEnvironment) account.versionReports = field('versionReports') === '1';

    // The interface language belongs to this browser (each colleague picks their own), not to the account.
    const uiLanguage = field('uiLanguage');
    if (/^(en|de|fr|it)$/.test(uiLanguage)) {
      setCookie(c, localeCookieName, uiLanguage, { ...localeCookieOptions, maxAge: 365 * 86400 });
      dropLegacyLocaleCookie(c);
    } else if (uiLanguage === 'auto') {
      deleteCookie(c, localeCookieName, localeCookieOptions);
      dropLegacyLocaleCookie(c);
    }

    await store.saveAccount(account);
    // The automatic API key check (shown on the settings page) and the settings_saved report.
    await reporting.run(account, 'afterSettingsSaved');
    return c.redirect(appUrl('/settings', { saved: '1', invalid: invalid.join(', ') || undefined }), 303);
  });

  // "Send configuration to Supertext": the account's language mapping, for Supertext support.
  app.post('/settings/configuration', async (c) => {
    const session = await current(c);
    if (!session) return c.redirect('/', 303);
    const form = await c.req.parseBody();
    if (!sessions.checkCsrf(session.cookie, String(form.csrf ?? ''))) return c.redirect('/?error=session', 303);
    const account = session.account;
    let outcome: 'sent' | 'off' | 'failed' = 'off';
    if (reporting.enabled(account)) {
      const languages = [
        ...(account.sourceLanguage ? [{ code: account.sourceLanguage, supertext: supertextSource(account.sourceLanguage, account.languageCodes) || null }] : []),
        ...account.targets.map((code) => ({ code, supertext: resolvedTarget(code, account.languageCodes) })),
      ];
      const result = await reporting.sendConfiguration(account, languages);
      outcome = result?.sent ? 'sent' : 'failed';
    }
    return c.redirect(appUrl('/settings', { config: outcome }), 303);
  });

  return app;
}

/** The request body, refused (`fileTooLarge`) when the Content-Length or the body itself is larger than `limit`. */
async function readLimited(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get('content-length') ?? '0') > limit) throw tooLarge();
  if (!request.body) return new Uint8Array(new ArrayBuffer(0));
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** A full HTML page from a JSX element. */
async function page(element: { toString(): string | Promise<string> }): Promise<string> {
  return `<!doctype html>\n${await element.toString()}`;
}
