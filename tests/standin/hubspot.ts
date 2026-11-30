import { BLOGS, HUB_DOMAIN, PORTAL_ID, seed } from './seed.js';

/**
 * A stand-in for the HubSpot calls the app makes: OAuth (install page, tokens,
 * introspection) and the content APIs for website pages, landing pages, blog
 * posts, marketing emails and knowledge base articles, with the sample account
 * of seed.ts. Behaves like HubSpot where the app depends on it: access tokens
 * expire (`expireTokens()`), language variants form groups listed in each
 * member's `translations`, a blog post can only get a language its blog has,
 * a page without a language needs `primaryLanguage`, and the knowledge base
 * answers 403 without its scopes. Not covered: anything the app doesn't call.
 */

type Kind = 'site-page' | 'landing-page' | 'blog-post' | 'email' | 'kb-article';
type Item = Record<string, unknown> & { id: string };

interface Entry {
  kind: Kind;
  live: Item;
  draft: Item;
  archived: boolean;
  /** The primary of its language group (itself for a primary). */
  group: string;
}

export interface HubSpotStandin {
  handle(request: Request): Promise<Response>;
  /** Every API request (method and path) after OAuth. */
  requests: { method: string; path: string; body?: unknown }[];
  /** The HubSpot user who logs in next (the token introspection reports them). */
  user: { id: number; email: string };
  /** The item as HubSpot has it now (draft fields), or undefined. */
  draft(id: string): Item | undefined;
  /** The items of a kind, archived ones included. */
  items(kind: Kind): Item[];
  /** Makes every access token expire (the next call gets 401). */
  expireTokens(): void;
  /** Revokes the refresh token (as uninstalling the app does). */
  revoke(): void;
  /** Install without the knowledge base scopes (an account without Service Hub Professional). */
  withoutKnowledgeBase(): void;
  /** Sets an item's state, as publishing or sending it in HubSpot would. */
  setState(id: string, state: string): void;
  /** Changes fields of an item, live and draft (an editor's change in HubSpot). */
  edit(id: string, fields: Record<string, unknown>): void;
  /** Adds an item (a primary), as creating it in HubSpot would. */
  add(kind: Kind, item: Item): void;
  /** Answers the next calls about an item with a status (503: HubSpot having a bad minute). */
  failItem(id: string, status: number, times?: number): void;
}

const PATHS: [Kind, RegExp][] = [
  ['site-page', /^\/cms\/pages\/2026-09\/site-pages/],
  ['landing-page', /^\/cms\/pages\/2026-09\/landing-pages/],
  ['blog-post', /^\/cms\/blogs\/2026-09\/posts/],
  ['email', /^\/marketing\/emails\/2026-09/],
  ['kb-article', /^\/cms\/knowledge-base\/2027-03-beta\/articles/],
];

const KB_LANGUAGES = ['en', 'de-ch', 'fr-ch', 'it-ch'];
export const KB_URL = 'https://help.swiss-chocolate.example';
/** The website's address: pages and posts are at `${SITE_URL}/${slug}`. */
export const SITE_URL = 'https://www.swiss-chocolate.example';
const KB_SCOPES = ['cms.knowledge_base.articles.read', 'cms.knowledge_base.articles.write', 'cms.knowledge_base.articles.publish'];

export function createHubSpotStandin(): HubSpotStandin {
  const entries = new Map<string, Entry>();
  for (const [kind, items] of Object.entries(seed()) as [Kind, Item[]][]) {
    for (const item of items) entries.set(item.id, { kind, live: item, draft: structuredClone(item), archived: false, group: item.id });
  }
  let nextId = 1000;
  let tokenCount = 0;
  const validTokens = new Set<string>();
  let refreshToken = 'standin-refresh';
  /** Items that answer with a status for a while (failItem). */
  const failing = new Map<string, { status: number; left: number }>();
  let kb = true;
  const granted = () => ['oauth', 'content', ...(kb ? KB_SCOPES : [])];

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const error = (status: number, message: string, category = 'VALIDATION_ERROR') =>
    json({ status: 'error', message, correlationId: '00000000-0000-0000-0000-000000000000', category }, status);
  const issue = () => {
    const token = `standin-token-${++tokenCount}`;
    validTokens.add(token);
    return token;
  };

  /** The language group's members other than `entry`, as HubSpot's `translations`. */
  const translations = (entry: Entry) => {
    const members = [...entries.values()].filter((e) => e.group === entry.group && !e.archived && e.kind === entry.kind);
    if (entry.kind === 'email') return undefined;
    if (entry.kind === 'kb-article') {
      // As on a real account (26 November 2026): language → { id, title, state }.
      const map: Record<string, unknown> = {};
      for (const member of members) {
        if (member !== entry) map[String(member.live.language)] = { id: String(member.live.id), title: member.live.title, state: member.live.state };
      }
      return map;
    }
    const map: Record<string, unknown> = {};
    for (const member of members) {
      if (member === entry) continue;
      map[String(member.live.language)] = { id: Number(member.live.id), name: member.live.name, state: member.live.state, slug: member.live.slug };
    }
    return map;
  };
  const view = (entry: Entry, which: 'live' | 'draft'): Item => {
    const item = structuredClone(entry[which]);
    const t = translations(entry);
    if (t !== undefined) item.translations = t;
    // An article's address: the knowledge base's language version and the article's path.
    if (entry.kind === 'kb-article') item.url = `${KB_URL}/${String(item.language)}/knowledge-base/${String(item.path)}`;
    else if (typeof item.slug === 'string') item.url = `${SITE_URL}/${item.slug}`.replace(/\/$/, '');
    if (entry.archived) item.archived = true;
    return item;
  };

  const state: HubSpotStandin = {
    requests: [],
    user: { id: 501, email: 'editor@swiss-chocolate.example' },
    draft: (id) => {
      const entry = entries.get(id);
      return entry ? view(entry, 'draft') : undefined;
    },
    items: (kind) => [...entries.values()].filter((e) => e.kind === kind).map((e) => view(e, 'draft')),
    expireTokens: () => validTokens.clear(),
    failItem: (id, status, times = 1) => {
      failing.set(id, { status, left: times });
    },
    revoke: () => {
      refreshToken = 'revoked';
      validTokens.clear();
    },
    withoutKnowledgeBase: () => {
      kb = false;
    },
    add: (kind, item) => {
      entries.set(item.id, { kind, live: item, draft: structuredClone(item), archived: false, group: item.id });
    },
    edit: (id, fields) => {
      const entry = entries.get(id);
      if (entry) for (const item of [entry.live, entry.draft]) Object.assign(item, structuredClone(fields));
    },
    setState: (id, value) => {
      const entry = entries.get(id);
      if (!entry) return;
      const published = /PUBLISHED/.test(value);
      for (const item of [entry.live, entry.draft]) {
        item.state = value;
        if (entry.kind === 'email') item.isPublished = published;
        else item.currentlyPublished = published;
      }
    },
    handle: async (request) => {
      const url = new URL(request.url);
      const path = url.pathname;

      // --- OAuth ---
      if (request.method === 'GET' && path === '/oauth/authorize') {
        const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
        if (!url.searchParams.get('client_id') || !url.searchParams.get('scope')?.split(' ').includes('content')) {
          return new Response('bad request', { status: 400 });
        }
        redirect.searchParams.set('code', 'standin-code');
        redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
        return new Response(null, { status: 302, headers: { Location: redirect.toString() } });
      }
      if (request.method === 'POST' && path === '/oauth/2026-09/token') {
        const form = new URLSearchParams(await request.text());
        if (!form.get('client_id') || !form.get('client_secret')) return json({ error: 'invalid_client' }, 400);
        if (form.get('grant_type') === 'authorization_code') {
          if (form.get('code') !== 'standin-code') return json({ error: 'invalid_grant', error_description: 'bad code' }, 400);
          refreshToken = 'standin-refresh';
          return json({ token_type: 'bearer', access_token: issue(), refresh_token: refreshToken, expires_in: 1800, hub_id: Number(PORTAL_ID), scopes: granted() });
        }
        if (form.get('grant_type') === 'refresh_token') {
          if (form.get('refresh_token') !== refreshToken || refreshToken === 'revoked') {
            return json({ error: 'invalid_grant', error_description: 'refresh token is invalid', status: 'BAD_REFRESH_TOKEN' }, 400);
          }
          return json({ token_type: 'bearer', access_token: issue(), refresh_token: refreshToken, expires_in: 1800, hub_id: Number(PORTAL_ID) });
        }
        return json({ error: 'unsupported_grant_type' }, 400);
      }
      if (request.method === 'POST' && path === '/oauth/2026-09/token/introspect') {
        const form = new URLSearchParams(await request.text());
        const token = form.get('token') ?? '';
        if (!validTokens.has(token)) return json({ active: false });
        return json({ active: true, token, hub_id: Number(PORTAL_ID), hub_domain: HUB_DOMAIN, user: state.user.email, user_id: state.user.id, scopes: granted(), token_use: 'access_token', expires_in: 1800 });
      }

      // --- Content APIs ---
      const auth = request.headers.get('authorization') ?? '';
      if (!validTokens.has(auth.replace(/^Bearer /, ''))) return error(401, 'The OAuth token used to make this call expired.', 'EXPIRED_AUTHENTICATION');
      // --- Uninstall (the app removes itself from the account) ---
      if (request.method === 'DELETE' && path === '/appinstalls/2026-09/external-install') {
        state.requests.push({ method: request.method, path });
        refreshToken = 'revoked';
        validTokens.clear();
        return new Response(null, { status: 204 });
      }
      // An item HubSpot refuses for a moment (failItem): the app must not lose the other items.
      for (const [id, fail] of failing) {
        if (!path.includes(id) || fail.left <= 0) continue;
        fail.left--;
        if (fail.left <= 0) failing.delete(id);
        state.requests.push({ method: request.method, path });
        return error(fail.status, 'HubSpot is temporarily unavailable.', 'SERVICE_UNAVAILABLE');
      }
      const match = PATHS.find(([, pattern]) => pattern.test(path));
      if (!match) return error(404, `Unknown path ${path}`, 'OBJECT_NOT_FOUND');
      const [kind, pattern] = match;
      if (kind === 'kb-article' && !kb) return error(403, 'This app hasn\'t been granted all required scopes to make this call.', 'MISSING_SCOPES');
      const rest = path.replace(pattern, '');
      const body = request.method === 'GET' || request.method === 'DELETE' ? undefined : ((await request.json().catch(() => ({}))) as Record<string, unknown>);
      state.requests.push({ method: request.method, path, ...(body !== undefined ? { body } : {}) });

      // List
      if (request.method === 'GET' && rest === '') {
        const all = [...entries.values()]
          .filter((e) => e.kind === kind && !e.archived)
          .sort((a, b) => String(b.live.updated ?? b.live.updatedAt ?? '').localeCompare(String(a.live.updated ?? a.live.updatedAt ?? '')));
        // HubSpot returns at most 100 per page.
        const limit = Math.min(100, Number(url.searchParams.get('limit')) || 20);
        const offset = Number(url.searchParams.get('after')) || 0;
        const page = all.slice(offset, offset + limit).map((e) => view(e, 'live'));
        return json({
          total: all.length,
          results: page,
          ...(offset + limit < all.length ? { paging: { next: { after: String(offset + limit), link: '' } } } : {}),
        });
      }

      // Language versions
      if (request.method === 'POST' && rest === '/multi-language/create-language-variation') {
        const source = entries.get(String(body?.id));
        if (!source || source.kind !== kind || source.archived) return error(404, 'Content not found', 'OBJECT_NOT_FOUND');
        const language = String(body?.language ?? '').toLowerCase();
        if (!language) return error(400, 'language is required');
        if (!source.live.language) {
          if (!body?.primaryLanguage) return error(400, 'The primary content has no language; set primaryLanguage.');
          source.live.language = source.draft.language = String(body.primaryLanguage);
        }
        if (kind === 'blog-post') {
          const blog = BLOGS.find((b) => b.id === source.live.contentGroupId);
          if (!blog?.translations.includes(language)) {
            return error(400, `Blog does not have a variation for language ${language}`); // HubSpot's wording (seen 17 October 2026)
          }
        }
        if ([...entries.values()].some((e) => e.group === source.group && e.live.language === language && !e.archived)) {
          return error(400, `A ${language} variation already exists`, 'CONFLICT');
        }
        const id = String(nextId++);
        const copy: Item = { ...structuredClone(source.draft), id, language, translatedFromId: source.live.id, state: 'DRAFT', currentlyPublished: false };
        // HubSpot puts the language in front of the original's slug ("blog/roasting" → "de-ch/blog/roasting", seen 26 November 2026).
        if (typeof source.draft.slug === 'string') copy.slug = `${language}/${source.draft.slug}`;
        entries.set(id, { kind, live: copy, draft: structuredClone(copy), archived: false, group: source.group });
        return json(view(entries.get(id)!, 'live'));
      }
      if (request.method === 'POST' && rest === '/clone' && kind === 'email') {
        const source = entries.get(String(body?.id));
        if (!source || source.kind !== 'email') return error(404, 'Email not found', 'OBJECT_NOT_FOUND');
        const id = String(nextId++);
        const copy: Item = {
          ...structuredClone(source.draft),
          id,
          name: String(body?.cloneName ?? `${source.live.name} (clone)`),
          language: String(body?.language ?? source.live.language),
          state: 'DRAFT',
          isPublished: false,
          clonedFrom: source.live.id,
        };
        entries.set(id, { kind, live: copy, draft: structuredClone(copy), archived: false, group: id });
        return json(copy);
      }
      if (request.method === 'POST' && rest === '' && kind === 'kb-article') {
        const primary = entries.get(String(body?.translationOfId ?? ''));
        const id = String(nextId++);
        const article: Item = {
          id,
          state: 'DRAFT',
          accessGroupIds: [],
          accessType: primary?.live.accessType ?? 'PUBLIC',
          archivedInDashboard: false,
          categoryId: body?.categoryId ?? primary?.live.categoryId,
          tagIds: [],
          ...body,
        };
        // HubSpot's wording (2027-03-beta, seen on a real account on 26 November 2026).
        const missing = ['knowledgeBaseId', 'language', 'title'].filter((field) => !article[field]);
        if (missing.length) return error(400, `Invalid input JSON on line 1, column 1. Some required fields were not set: [${missing.join(', ')}]`);
        // The sample knowledge base has English and German, French and Italian (Switzerland).
        if (!KB_LANGUAGES.includes(String(article.language))) {
          return error(400, `'${article.language}' is invalid or not supported by this knowledge base. Supported languages are: ${KB_LANGUAGES.join(', ')}.`);
        }
        // Tags belong to one language: the primary's tag IDs aren't found for a translation (seen on a real account).
        if (primary && Array.isArray(body?.tagIds) && body.tagIds.length > 0) {
          return error(404, `The following tag ids were not found in the knowledge base: [${body.tagIds.join(', ')}].`);
        }
        entries.set(id, { kind, live: article, draft: structuredClone(article), archived: false, group: primary ? primary.group : id });
        return json(view(entries.get(id)!, 'live'));
      }

      // Push the draft live (pages, posts: 204; articles: the article, published). Emails have no such call.
      // As on a real account (27 November 2026): a page or post that was never published stays a draft.
      const push = rest.match(/^\/([^/]+)\/draft\/push-live$/);
      if (request.method === 'POST' && push && kind !== 'email') {
        const target = entries.get(decodeURIComponent(push[1]));
        if (!target || target.kind !== kind || target.archived) return error(404, 'Not found', 'OBJECT_NOT_FOUND');
        if (kind === 'kb-article') Object.assign(target.draft, { state: 'PUBLISHED' });
        else Object.assign(target.draft, { currentState: target.live.currentState, state: target.live.state, currentlyPublished: target.live.currentlyPublished });
        target.live = structuredClone(target.draft);
        return kind === 'kb-article' ? json(view(target, 'live')) : new Response(null, { status: 204 });
      }
      // Schedule publishing (pages, posts). HubSpot's checks as seen on a real account (27 November 2026);
      // the stand-in publishes at once instead of at the date.
      if (request.method === 'POST' && rest === '/schedule' && kind !== 'email' && kind !== 'kb-article') {
        const target = entries.get(String(body?.id ?? ''));
        if (!target || target.kind !== kind || target.archived) return error(404, 'Not found', 'OBJECT_NOT_FOUND');
        if (!(Date.parse(String(body?.publishDate ?? '')) > Date.now())) return error(400, 'Errors validating ContentScheduleRequest: publishDate must be in the future');
        const post = target.draft;
        if (kind === 'blog-post' && !post.blogAuthorId) return error(400, 'Scheduled or published blog posts must have an author', 'MISSING_NECESSARY_PUBLISH_VALUE');
        if (kind === 'blog-post' && !post.featuredImage && post.useFeaturedImage !== false) {
          return error(400, 'Scheduled or published blog posts must have a featured image', 'MISSING_NECESSARY_PUBLISH_VALUE');
        }
        Object.assign(target.draft, { currentState: 'PUBLISHED', state: 'PUBLISHED', currentlyPublished: true, publishDate: String(body?.publishDate) });
        target.live = structuredClone(target.draft);
        return new Response(null, { status: 204 });
      }

      // One item
      const one = rest.match(/^\/([^/]+)(\/draft)?$/);
      const entry = one ? entries.get(decodeURIComponent(one[1])) : undefined;
      if (!one || !entry || entry.kind !== kind) return error(404, 'Not found', 'OBJECT_NOT_FOUND');
      if (request.method === 'GET') {
        if (entry.archived && !one[2]) return error(404, 'Not found', 'OBJECT_NOT_FOUND');
        return json(view(entry, one[2] ? 'draft' : 'live'));
      }
      if (request.method === 'PATCH' && one[2]) {
        Object.assign(entry.draft, structuredClone(body ?? {}));
        return json(view(entry, 'draft'));
      }
      if (request.method === 'PATCH' && kind === 'kb-article' && body?.archived === true) {
        entry.archived = true;
        return new Response(null, { status: 204 });
      }
      if (request.method === 'DELETE') {
        entry.archived = true;
        return new Response(null, { status: 204 });
      }
      return error(405, 'Method not allowed');
    },
  };
  return state;
}
