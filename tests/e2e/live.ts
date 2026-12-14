/**
 * End-to-end test against the REAL Supertext API. There is no HubSpot account in CI, so the
 * app talks to the stand-in HubSpot (tests/standin/hubspot.ts with the sample account of
 * seed.ts, in this process) and to the real Supertext API (SUPERTEXT_API_KEY_V2, or with
 * E2E_API=v1 SUPERTEXT_API_KEY, on the app, never typed into the page). Version reports are off.
 *
 * Through the app's own pages, like an editor: connect HubSpot (the stand-in's OAuth),
 * choose English → Swiss German, French and Italian (de-CH, fr-CH, it-CH) in the settings,
 * test the connection, then translate the sample website page, landing page, blog post,
 * marketing email and knowledge base article on the Translate page. Then the language
 * versions the stand-in HubSpot received are checked: one per item and language, drafts
 * (never published or sent), every text the app translates filled and mostly changed, HubL,
 * links and formatting kept, nothing of the protocol left, really in the target language
 * (de-CH without "ß"), originals untouched. Translating again with "Update existing
 * versions" updates the same drafts in place. See "End-to-end tests" in docs/DEVELOPER.md.
 *
 *   SUPERTEXT_API_KEY=… npx tsx tests/e2e/live.ts                  (Classic API, the default)
 *   E2E_API=v2 SUPERTEXT_API_KEY_V2=… npx tsx tests/e2e/live.ts    (platform API)
 *
 * Which texts count is decided by the app's own extraction (src/hubspot/content.ts), so the
 * test follows its field rules; what the translation does with them is checked here.
 */
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { extractItem, type Item, type Kind } from '../../src/hubspot/content.js';
import { HUBL } from '../../src/hubspot/rich-text.js';
import { MemoryStore } from '../../src/store/store.js';
import { createHubSpotStandin, KB_URL, SITE_URL } from '../standin/hubspot.js';
import { createSupertextStandin } from '../standin/supertext.js';
import { PORTAL_ID } from '../standin/seed.js';

/**
 * Which Supertext API: E2E_API=v1 (the default, like a new installation: *Classic API* checked,
 * SUPERTEXT_API_KEY) or E2E_API=v2 (*Classic API* unchecked, the platform API with SUPERTEXT_API_KEY_V2).
 */
const classic = process.env.E2E_API !== 'v2';
const keyName = classic ? 'SUPERTEXT_API_KEY' : 'SUPERTEXT_API_KEY_V2';
const key = process.env.E2E_STANDIN === '1' ? (classic ? 'stand-in' : 'st_live_stand-in') : (process.env[keyName] ?? '');
if (!key.trim()) {
  console.log(`::error::${keyName} is not set`);
  process.exit(1);
}
console.log(`note API: ${classic ? 'Classic API (v1)' : 'platform API (v2)'}`);
const artifacts = new URL('./artifacts/', import.meta.url).pathname;
mkdirSync(artifacts, { recursive: true });

/** HubSpot language → the Supertext code the settings must map it to. */
const TARGETS: Record<string, string> = { 'de-ch': 'de-CH', 'fr-ch': 'fr-CH', 'it-ch': 'it-CH' };
const LANG: Record<string, string> = { 'de-ch': 'de', 'fr-ch': 'fr', 'it-ch': 'it' };

/** The sample items; the blog only has German and French variants (HubSpot refuses others). */
const ITEMS: { kind: Kind; id: string; languages: string[] }[] = [
  { kind: 'site-page', id: '101', languages: ['de-ch', 'fr-ch', 'it-ch'] },
  { kind: 'landing-page', id: '201', languages: ['de-ch', 'fr-ch', 'it-ch'] },
  { kind: 'blog-post', id: '301', languages: ['de-ch', 'fr-ch'] },
  { kind: 'email', id: '401', languages: ['de-ch', 'fr-ch', 'it-ch'] },
  { kind: 'kb-article', id: '501', languages: ['de-ch', 'fr-ch', 'it-ch'] },
  // Linked articles: "Returning an order" links to 501 and to 503, which is translated after it.
  { kind: 'kb-article', id: '502', languages: ['de-ch', 'fr-ch', 'it-ch'] },
  { kind: 'kb-article', id: '503', languages: ['de-ch', 'fr-ch', 'it-ch'] },
  // Last: the contact page, which "About us" (button) and "Returning an order" (text) link to; their links wait for it.
  { kind: 'site-page', id: '102', languages: ['de-ch', 'fr-ch', 'it-ch'] },
];

const failures: string[] = [];
function check(name: string, ok: boolean, detail = ''): boolean {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
}
const note = (text: string) => console.log(`note ${text}`);

// Common words, to tell the languages apart. Lower case, whole words.
const STOPWORDS: Record<string, string[]> = {
  en: ['the', 'and', 'is', 'are', 'with', 'for', 'you', 'your', 'our', 'of', 'to', 'we', 'who', 'what', 'this', 'from', 'in', 'on', 'since', 'us'],
  de: ['der', 'die', 'das', 'und', 'ist', 'sind', 'mit', 'für', 'sie', 'ihre', 'ihr', 'unser', 'unsere', 'wir', 'eine', 'ein', 'den', 'zu', 'von', 'was', 'diese', 'im', 'am', 'seit', 'uns', 'in'],
  fr: ['le', 'la', 'les', 'et', 'est', 'sont', 'avec', 'pour', 'vous', 'votre', 'vos', 'notre', 'nos', 'nous', 'des', 'une', 'un', 'du', 'de', 'qui', 'que', 'ce', 'dans', 'depuis', 'à'],
  it: ['il', 'lo', 'la', 'gli', 'le', 'e', 'è', 'sono', 'con', 'per', 'lei', 'sua', 'suo', 'nostro', 'nostra', 'nostri', 'noi', 'una', 'un', 'del', 'della', 'di', 'che', 'chi', 'questa', 'nel', 'dal', 'a'],
};
const words = (text: string) => text.toLowerCase().match(/\p{L}+/gu) ?? [];
const score = (text: string, lang: string) => words(text).filter((w) => STOPWORDS[lang].includes(w)).length;
const LEFTOVERS = ['data-st-id', 'data-hs=', 'data-st-ph', 'st-ph-'];
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const sorted = (list: string[]) => [...list].sort().join(' ');
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(HUBL, ' ').replace(/\s+/g, ' ').trim();

/** The texts the app translates in an item, by key (its own extraction). */
function texts(kind: Kind, item: Item): Map<string, string> {
  const { extraction } = extractItem(kind, item);
  const map = new Map<string, string>();
  extraction.keys.forEach((k, i) => {
    const segment = extraction.segments[i];
    // Restore the HubL placeholders, so the text is compared as the editor sees it.
    let n = 0;
    map.set(k, segment.html.replace(/<span data-hs="\d+"[^>]*>[^<]*<\/span>/g, () => segment.tags[n++] ?? ''));
  });
  return map;
}

// --- Stand-in HubSpot (and, for the Supertext stand-in's /report, nothing live) -------------
const listen = (fetch: (request: Request) => Response | Promise<Response>, port = 0) =>
  new Promise<string>((resolve) => {
    const server = serve({ fetch, port, hostname: '127.0.0.1' }, () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  });
const hubspot = createHubSpotStandin();
const reports = createSupertextStandin();
const hubspotUrl = await listen((request) => hubspot.handle(request));
const reportsUrl = await listen((request) => (new URL(request.url).pathname.startsWith('/v2/') ? reports.handleV2(new Request(request.url.replace('/v2/', '/v1/'), request)) : reports.handle(request)));
const sources = new Map(ITEMS.map(({ kind, id }) => [id, structuredClone(hubspot.draft(id)!)]));
for (const { kind, id } of ITEMS) check(`sample ${kind} ${id} exists`, Boolean(sources.get(id)) && texts(kind, sources.get(id)!).size > 0);

const port = Number(process.env.E2E_PORT || 8791);
const appUrl = `http://127.0.0.1:${port}`;
const app = createApp({
  config: loadConfig({
    APP_URL: appUrl,
    HUBSPOT_CLIENT_ID: 'e2e',
    HUBSPOT_CLIENT_SECRET: 'e2e-secret',
    HUBSPOT_APP_BASE: hubspotUrl,
    HUBSPOT_API_BASE: hubspotUrl,
    [keyName]: key,
    SUPERTEXT_API_KEY_ACCOUNT: PORTAL_ID,
    // The live API (SUPERTEXT_API_ENDPOINT unset). Reports off, and if anything reported, the stand-in gets it.
    SUPERTEXT_VERSION_REPORTS: '0',
    SUPERTEXT_REPORT_URL: `${reportsUrl}/report`,
    // Only to try changes to this test without a key: E2E_STANDIN=1 translates with the stand-in.
    ...(process.env.E2E_STANDIN === '1' ? { SUPERTEXT_API_ENDPOINT: `${reportsUrl}/v1/`, SUPERTEXT_API_V2_ENDPOINT: `${reportsUrl}/v2/` } : {}),
  }),
  store: new MemoryStore(),
});
app.use('/static/*', serveStatic({ root: new URL('../../public/', import.meta.url).pathname, rewriteRequestPath: (path) => path.replace(/^\/static/, '') }));
await listen(app.fetch, port);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, locale: 'en-US' });
page.setDefaultTimeout(30_000);

// --- Connect HubSpot (the stand-in approves at once) and save the settings -----------------
await page.goto(`${appUrl}/?lang=en`);
await Promise.all([page.waitForURL(`${appUrl}/settings`), page.click('text=Connect HubSpot')]);
check('connected to HubSpot (stand-in OAuth)', page.url() === `${appUrl}/settings`, page.url());
check('settings: no API key typed in (the server\'s is used)', (await page.locator('input[name="apiKey"]').inputValue()) === '');
check('settings: a new installation has the Classic API checked', await page.isChecked('input[name="classicApi"]'));
check('settings: a new installation talks to the live Supertext API', (await page.locator('select[name="environment"]').inputValue()) === 'live');
check('settings: the address in use is the live one', (await page.locator('#api-url').textContent()) === 'https://api.supertext.com/v1/', (await page.locator('#api-url').textContent()) ?? '');
if (!classic) await page.uncheck('input[name="classicApi"]');
await page.selectOption('select[name="sourceLanguage"]', 'en');
for (const [code, supertext] of Object.entries(TARGETS)) {
  await page.check(`#t-${code}`);
  const preselected = await page.inputValue(`select[name="code:${code}"]`);
  check(`settings: ${code} preselects ${supertext}`, preselected === supertext, preselected);
  if (preselected !== supertext) {
    await page.locator(`select[name="code:${code}"]`).evaluate((select, value) => {
      (select as HTMLSelectElement).value = value;
    }, supertext);
  }
}
// Links that follow the language are a beta, off by default: turn them on, the link checks below need them.
await page.check('input[name="translateLinks"]');
await page.click('button.primary');
await page.waitForSelector('.notice.success');
const settingsWarnings = await page.locator('.notice.warning, .notice.error').allTextContents();
check('settings saved without warnings or errors', settingsWarnings.length === 0, settingsWarnings.map((s) => s.replace(/\s+/g, ' ').trim()).join(' | '));
await page.click('#test-button');
await page.waitForSelector('#test-result.ok, #test-result.failed', { timeout: 60_000 });
check('settings: Test connection against the real API', (await page.locator('#test-result.ok').count()) === 1, (await page.locator('#test-result').textContent())?.trim());
await page.screenshot({ path: `${artifacts}settings.png`, fullPage: true });
// With a key, Supertext translates: the file route (Export for translation, Import translation) is hidden.
await page.goto(`${appUrl}/?kind=site-page&lang=en`);
check('translate: no Export for translation with an API key', (await page.locator('#export-section').count()) === 0);
check('translate: no Import translation tab with an API key', (await page.locator('a[href="/import"]').count()) === 0);
// No language ticked: nothing to translate into, so the button is off.
{
  const boxes = await page.locator('input[name="language"]').all();
  for (const box of boxes) await box.uncheck();
  check('translate: the button is off without a language', await page.locator('#translate-button').isDisabled());
  for (const box of boxes) await box.check();
  check('translate: the button is on with a language', await page.locator('#translate-button').isEnabled());
}
if (!classic) {
  // Expert review: the real GET /features answers for the configured languages (Dutch was refused in December 2026).
  const answer = await page.evaluate(async () => {
    const csrf = document.body.getAttribute('data-csrf') ?? '';
    const response = await fetch('/api/reviews/availability', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ languages: Array.from(document.querySelectorAll<HTMLInputElement>('input[name="language"]')).map((i) => i.value), sources: ['en'] }),
    });
    return { status: response.status, json: (await response.json()) as { unavailable?: unknown } };
  });
  check('expert review: the live availability check answers', answer.status === 200 && Array.isArray(answer.json.unavailable), JSON.stringify(answer.json));
}

// --- Translating on the Translate page ------------------------------------------------------
/** `failed`: how many results are expected to fail (an item the stand-in refuses on purpose). */
async function translate(label: string, kind: Kind, id: string | string[], languages: string[], overwrite: boolean, expect: string, failed = 0): Promise<void> {
  const ids = Array.isArray(id) ? id : [id];
  const tag = `${label}: ${kind} ${ids.join('+')}`;
  await page.goto(`${appUrl}/?kind=${kind}&lang=en`);
  await page.locator('#translate-form').waitFor();
  // A batch: several items checked, one job.
  for (const each of ids) await page.check(`input[name="item"][value="${each}"]`);
  for (const code of Object.keys(TARGETS)) {
    const box = page.locator(`input[name="language"][value="${code}"]`);
    if (!check(`${tag}: ${code} offered`, (await box.count()) === 1)) continue;
    if (languages.includes(code)) await box.check();
    else await box.uncheck();
  }
  if (overwrite) await page.check('#overwrite');
  else await page.uncheck('#overwrite');
  const started = Date.now();
  await page.click('#translate-button');
  // The page polls the job and reloads with ?job=… when it has finished.
  await page.waitForURL(/[?&]job=/, { timeout: 20 * 60_000 });
  await page.locator('.job').waitFor();
  await page.screenshot({ path: `${artifacts}${label}-${kind}-${ids.join('+')}.png`, fullPage: true });
  console.log(`${tag}: ${Math.round((Date.now() - started) / 1000)} s`);
  const summary = ((await page.locator('.job .notice').first().textContent()) ?? '').replace(/\s+/g, ' ').trim();
  check(`${tag}: ${expect}`, summary === expect, summary);
  const errors = (await page.locator('main .notice.error').allTextContents()).map((e) => e.replace(/\s+/g, ' ').trim());
  check(`${tag}: no error shown`, errors.length === 0, errors.join(' | '));
  const failures = (await page.locator('.job .result.failed').allTextContents()).map((e) => e.replace(/\s+/g, ' ').trim());
  check(`${tag}: ${failed} result(s) failed`, failures.length === failed, failures.join(' | '));
}

/** The language versions of an item: variants of its group, or (emails) its clones. */
function versions(kind: Kind, id: string): Map<string, Item[]> {
  const all = hubspot.items(kind).filter((item) => !item.archived && item.id !== id);
  const mine = all.filter((item) =>
    kind === 'email' ? String(item.clonedFrom) === id : String(item.translatedFromId ?? item.translationOfId ?? '') === id,
  );
  const out = new Map<string, Item[]>();
  for (const item of mine) {
    const lang = String(item.language ?? '').toLowerCase();
    out.set(lang, [...(out.get(lang) ?? []), item]);
  }
  return out;
}

/** Checks one language version against its source. */
function checkVersion(tag: string, kind: Kind, source: Item, version: Item, lang: string): void {
  check(`${tag}: a draft, not published or sent`, version.state === 'DRAFT' && !version.currentlyPublished && !version.isPublished, String(version.state));
  // Translate the addresses (on by default): a new version gets an ASCII address in its language, with HubSpot's prefix.
  const address = kind === 'kb-article' ? 'path' : kind === 'email' ? '' : 'slug';
  if (address && String(source[address] ?? '')) {
    const was = String(source[address]).split('/').pop() ?? '';
    const now = String(version[address] ?? '');
    const last = now.split('/').pop() ?? '';
    // A word can rightly stay the same ("contact" in French), so an unchanged one is only noted.
    check(`${tag}: the address is a clean address`, /^[a-z0-9]+(-[a-z0-9]+)*$/.test(last), `${source[address]} → ${now}`);
    if (last === was) note(`${tag}: the address "${was}" stayed the same`);
    if (address === 'slug') check(`${tag}: the address keeps the language prefix`, now.startsWith(`${lang}/`), now);
  }
  const before = texts(kind, source);
  const after = texts(kind, version);
  if (!check(`${tag}: the same texts`, sorted([...after.keys()]) === sorted([...before.keys()]), `${after.size}/${before.size}`)) return;
  let changed = 0;
  let all = '';
  for (const [k, s] of before) {
    const t = after.get(k) ?? '';
    if (!check(`${tag}: ${k} filled`, plain(t) !== '', plain(s).slice(0, 40))) continue;
    if (plain(t) !== plain(s)) changed++;
    else note(`${tag}: ${k} "${plain(s).slice(0, 60)}" unchanged`);
    all += ` ${plain(t)}`;
    const left = LEFTOVERS.filter((l) => t.includes(l));
    if (left.length) check(`${tag}: ${k} has no protocol leftovers`, false, left.join(', '));
    if ((s.match(HUBL) ?? []).length) {
      check(`${tag}: ${k} keeps its HubL`, sorted(t.match(HUBL) ?? []) === sorted(s.match(HUBL) ?? []));
      // A token that stands apart in the original stands apart in the translation ("Hallo {{ contact.firstname }}", not "Hallo{{ … }}").
      const glued = [...t.matchAll(HUBL)].filter((m) => /[\p{L}\p{N}]/u.test(t[(m.index ?? 0) - 1] ?? '') && /\s/.test(s[s.indexOf(m[0]) - 1] ?? ''));
      check(`${tag}: ${k} keeps the space before its HubL`, glued.length === 0, glued.map((m) => t.slice(Math.max(0, (m.index ?? 0) - 12), (m.index ?? 0) + m[0].length)).join(' | '));
    }
    // Punctuation doesn't wander into the next paragraph ("<p>, Die Blätter …", seen with empty placeholders).
    const stray = /<(p|li|h[1-6])\b[^>]*>\s*[,;:.]/i;
    if (!stray.test(s)) check(`${tag}: ${k} starts no paragraph with punctuation`, !stray.test(t), t.match(stray)?.[0]);
    // Links between articles point to the translations (checked below); the others stay as they are.
    if (hrefs(s).length && kind !== 'kb-article') check(`${tag}: ${k} keeps its links`, sorted(hrefs(t)) === sorted(hrefs(s)));
    if (hrefs(s).length && kind === 'kb-article') check(`${tag}: ${k} keeps its links`, hrefs(t).length === hrefs(s).length, `${hrefs(t).length}/${hrefs(s).length}`);
    for (const [what, needle] of [['bold', '<strong'], ['italics', '<em'], ['list items', '<li']]) {
      if (count(s, needle)) check(`${tag}: ${k} keeps its ${what}`, count(t, needle) === count(s, needle), `${count(t, needle)}/${count(s, needle)}`);
    }
  }
  // Short texts can rightly stay the same (a greeting like "Hi {{ contact.firstname }},", a product
  // name), and an email has only a handful of texts: 70% keeps the check meaningful without flaking.
  // The contact page has three words ("Contact" stays "Contact" in French): it is here for its links only.
  if (source.id === '102') return;
  check(`${tag}: texts were changed by the translation`, before.size > 0 && changed / before.size >= 0.7, `${changed}/${before.size} texts`);
  const scores = Object.fromEntries(Object.keys(STOPWORDS).map((l) => [l, score(all, l)]));
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
  check(`${tag}: text is in the target language`, best === LANG[lang], JSON.stringify(scores));
  if (lang === 'de-ch') check(`${tag}: Swiss German spelling (no "ß")`, !all.includes('ß'));
}

// --- First translation: every item into its languages ----------------------------------------
for (const { kind, id, languages } of ITEMS) {
  await translate('first-run', kind, id, languages, false, `Done: ${languages.length} created, 0 updated, 0 kept, 0 failed.`);
}
const firstIds = new Map<string, string>();
for (const { kind, id, languages } of ITEMS) {
  const source = sources.get(id)!;
  check(`${kind} ${id}: original unchanged`, JSON.stringify(texts(kind, hubspot.draft(id)!)) === JSON.stringify(texts(kind, source)));
  const found = versions(kind, id);
  for (const lang of languages) {
    const tag = `${kind} ${id} → ${TARGETS[lang]}`;
    const list = found.get(lang) ?? [];
    if (!check(`${tag}: exactly one language version`, list.length === 1, String(list.length))) continue;
    firstIds.set(`${id}:${lang}`, list[0].id);
    checkVersion(tag, kind, source, list[0], lang);
  }
}

// --- Links between articles: in the language of the translation, also the one translated later ---
for (const lang of ['de-ch', 'fr-ch', 'it-ch']) {
  const id = (original: string) => firstIds.get(`${original}:${lang}`) ?? '';
  const address = (original: string) => `/${lang}/knowledge-base/${String(hubspot.draft(id(original))?.path ?? '')}`;
  const returning = hrefs(String(hubspot.draft(id('502'))?.body ?? ''));
  check(`links ${lang}: "Returning an order" links to the translated "Track my order"`, returning[0] === `${KB_URL}${address('501')}`, returning[0]);
  check(`links ${lang}: … and, once translated, to "Damaged chocolate" with its anchor`, returning[1] === `${address('503')}#photos`, returning[1]);
  const contact = `${SITE_URL}/${String(hubspot.draft(firstIds.get(`102:${lang}`) ?? '')?.slug ?? '')}`;
  check(`links ${lang}: … keeps its anchor link, and points to the contact page translated last`, returning[2] === '#before' && returning[3] === contact, returning.slice(2).join(' '));
  const button = (hubspot.draft(id('101')) as any)?.widgets?.cta?.body?.link?.url;
  check(`links ${lang}: the button of "About us" points to the translated contact page, with its ID`, button?.href === contact && String(button?.content_id) === firstIds.get(`102:${lang}`), JSON.stringify(button));
  const blogVersion = firstIds.get(`301:${lang}`);
  const roasting = (hubspot.draft(id('401')) as any)?.content?.widgets?.roasting?.body?.link?.url?.href;
  if (blogVersion) check(`links ${lang}: the email's link points to the translated blog post`, roasting === `${SITE_URL}/${String(hubspot.draft(blogVersion)?.slug)}`, roasting);
  const damaged = hrefs(String(hubspot.draft(id('503'))?.body ?? ''));
  check(`links ${lang}: "Damaged chocolate" links to the translated "Returning an order"`, damaged[0] === `${KB_URL}${address('502')}`, damaged[0]);
}

// --- Again with "Update existing versions", as one batch: the same drafts, updated in place ----
const again = ITEMS.filter((item) => item.kind === 'site-page');
const pageLanguages = again[0].languages;
// A localized screenshot in the German "About us": the update below must keep it.
const germanAbout = firstIds.get('101:de-ch') ?? '';
const localized = structuredClone((hubspot.draft(germanAbout) as any).widgets);
localized.hero_image.body.img.src = 'https://cdn.example.com/workshop-de.jpg';
hubspot.edit(germanAbout, { widgets: localized });
const countBefore = hubspot.items('site-page').length;
await translate(
  'second-run',
  'site-page',
  again.map((item) => item.id),
  pageLanguages,
  true,
  `Done: 0 created, ${again.length * pageLanguages.length} updated, 0 kept, 0 failed.`,
);
check('batch: the job names both pages', /About us and 1 more/.test((await page.locator('.job h2').textContent()) ?? ''));
check('batch: both pages stay checked after the reload', (await page.locator('input[name="item"]:checked').count()) === again.length);
check('images: the localized screenshot is kept on the update', (hubspot.draft(germanAbout) as any)?.widgets?.hero_image?.body?.img?.src === 'https://cdn.example.com/workshop-de.jpg');
await page.goto(`${appUrl}/images?status=own&lang=en`);
check('images: the Images tab lists it as its own image', (await page.locator('table.images tbody tr').count()) === 1, String(await page.locator('table.images tbody tr').count()));
check('updating makes no new items', hubspot.items('site-page').length === countBefore, `${countBefore} → ${hubspot.items('site-page').length}`);
for (const item of again) {
  const updated = versions(item.kind, item.id);
  for (const lang of item.languages) {
    const tag = `updated ${item.kind} ${item.id} → ${TARGETS[lang]}`;
    const list = updated.get(lang) ?? [];
    if (check(`${tag}: same draft updated in place`, list.length === 1 && list[0].id === firstIds.get(`${item.id}:${lang}`))) {
      checkVersion(tag, item.kind, sources.get(item.id)!, list[0], lang);
    }
  }
}

// --- A batch goes on after an item HubSpot refuses: the articles again, the middle one failing --
// HubSpot answers 503 for article 502 while the batch loads it (more often than the app retries):
// 502 fails on its own, and 501 and 503 are still translated with the real API.
const [kbFirst, kbFailing, kbLast] = ['501', '502', '503'];
hubspot.failItem(kbFailing, 503, 5);
await translate('failed-item', 'kb-article', [kbFirst, kbFailing, kbLast], ['de-ch'], true, 'Done: 0 created, 2 updated, 0 kept, 1 failed.', 1);
hubspot.failItem(kbFailing, 503, 0);
check('failed-item: the failed result names HubSpot', ((await page.locator('.job .result.failed').first().textContent()) ?? '').includes('HubSpot'));
check('failed-item: the articles before and after it were translated', (await page.locator('.job .result.updated').count()) === 2);
for (const id of [kbFirst, kbLast]) {
  const version = hubspot.draft(firstIds.get(`${id}:de-ch`) ?? '');
  const text = version ? [...texts('kb-article', version).values()].map(plain).join(' ') : '';
  check(`failed-item: article ${id} → de-CH is German`, score(text, 'de') > score(text, 'fr'), text.slice(0, 60));
}

// --- Publish translations right away (off by default): the blog post again, now published -----
await page.goto(`${appUrl}/settings?lang=en`);
check('settings: Publish translations right away is off by default', !(await page.locator('input[name="publishTranslations"]').isChecked()));
await page.check('input[name="publishTranslations"]');
await page.click('button.primary');
await page.waitForSelector('.notice.success');
const post = ITEMS.find((item) => item.kind === 'blog-post')!;
await translate('publish', post.kind, post.id, post.languages, true, `Done: 0 created, ${post.languages.length} updated, 0 kept, 0 failed.`);
check('publish: the results say published', (await page.locator('.job .result.updated').allTextContents()).every((text) => text.trim() === 'Updated and published'));
for (const lang of post.languages) {
  const id = firstIds.get(`${post.id}:${lang}`) ?? '';
  const live = hubspot.draft(id);
  check(`publish: blog post → ${TARGETS[lang]} is published`, live?.state === 'PUBLISHED' && live?.currentlyPublished === true, String(live?.state));
}

// --- History: every job of this run, each opening its results ---------------------------------
await page.goto(`${appUrl}/history?lang=en`);
const historyRows = await page.locator('.history-table a[href^="/history/"]').count();
check('history: every translation of this run is listed', historyRows === ITEMS.length + 3, `${historyRows} rows`);
await page.locator('.history-table a[href^="/history/"]').first().click();
await page.locator('.job').waitFor();
check('history: the latest translation opens with its results', (await page.locator('.job h2').textContent())?.includes('How we roast our cocoa beans') ?? false, (await page.locator('.job h2').textContent()) ?? '');

// --- Disconnect: the app removes itself from HubSpot and deletes the account's data ------------
await page.goto(`${appUrl}/settings?lang=en`);
page.once('dialog', (dialog) => void dialog.accept());
await page.locator('#disconnect-form button').click();
await page.waitForURL(/disconnected=1/);
check('disconnect: the app uninstalled itself in HubSpot', hubspot.requests.some((r) => r.method === 'DELETE' && r.path === '/appinstalls/2026-09/external-install'));
check('disconnect: the connect page is shown again', (await page.locator('a[href="/oauth/start"]').count()) > 0);

await browser.close();
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nAll end-to-end checks passed.');
process.exit(0);
