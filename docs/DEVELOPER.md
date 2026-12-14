# Developer guide — Supertext Translation for HubSpot

A hosted app: a Node.js/TypeScript service (Hono, server-rendered pages) that users install in their HubSpot account with OAuth 2. It reads website pages, landing pages, blog posts, marketing emails and knowledge base articles through HubSpot's content APIs, translates them with the Supertext AI file translation API and writes each language as a draft language version. Hosted on Railway. HubSpot has no extension point in its content editors, so the app has its own *Translate* page; the HubSpot app definition (`hubspot-project/`) only declares OAuth.

## Repository layout

```
src/
  server.ts               entry: database, static files, HTTP server
  app.ts                  routes (Hono): start/translate page, OAuth, settings, API for the page's script, health
  config.ts               environment variables
  version.ts              version from package.json, release link
  auth/session.ts         signed session cookies, CSRF tokens, OAuth state
  hubspot/
    client.ts             OAuth (install URL, code exchange, refresh, introspection); HTTP client with 401 refresh and 429 retries
    tokens.ts             TokenManager: keeps access tokens fresh, one refresh per account at a time, forgets revoked tokens
    content.ts            the five kinds: endpoints (list, read, draft, language version, remove), states, translations, editor links, what is translated
    extract.ts            Extraction: segments of an item and writing the translations back; the module (widget) walker
    rich-text.ts          HTML ↔ segments: one per paragraph, HubL placeholders, alt/title attributes
  translation/
    translate.ts          one item × one language: segments → Supertext (or `produce`: an imported file) → version draft
    files.ts              translation files: export (XLIFF/HTML) and import with the SDK's TranslationFiles, reference format
    jobs.ts               a job: one item or a batch of up to 50 × languages, progress, error handling
    catalog.ts            the Translate page's list: all items of a kind (pages of 100, kept a minute), search and filters
    languages.ts          HubSpot language codes, Supertext mapping, names
    slug.ts               translated addresses: a slug's words, ASCII slugs per language, the version's prefix kept
    links.ts              links between pages, posts, articles (and from emails): pointed to the same language, waiting ones fixed later
    images.ts             images in translations: image slots of the written fields, the record per version, keeping a version's own images on updates
  supertext/
    client.ts             the app's layer over the Supertext SDK: one client per account (forReview(): the review service client for languages with Translation review), SDK error codes → app errors
  store/
    store.ts              Store interface, in-memory store, AES-GCM for tokens and keys
    postgres.ts           PostgreSQL store (creates its database and tables)
  reporting.ts            Commando Center glue (Supertext Plugin Health)
  i18n/                   en, de, fr, it messages; translator; LocalizedError
  views/                  server-rendered pages (hono/jsx): connect, translate (with Export for translation), import, job panel and job rows, history (all jobs, one job), links, settings
public/                   app.js (selection, start, polling, test connection), app.css (Supertext's look, see Look and feel), supertext-logo.svg, favicon.svg, fonts/ (Inter, SIL Open Font License); linked as /static/app.css?v=<content hash> (views/layout.tsx), cached for a year, pages never cached
hubspot-project/          the HubSpot app definition (developer platform 2026.09): OAuth, scopes, redirect URLs
scripts/probe.ts          look at a real account (read-only)
scripts/smoke.sh          the built app against the stand-ins (CI)
scripts/vendor-sdk.sh     updates vendor/supertext-sdk
scripts/vendor-plugin-health.sh  updates vendor/supertext-plugin-health
vendor/supertext-sdk/     the Supertext SDK (TypeScript, built), the app's `supertext-sdk` dependency
vendor/supertext-plugin-health/  Supertext Plugin Health (TypeScript, built), the app's `supertext-plugin-health` dependency
tests/                    Vitest tests; standin/ (HubSpot and Supertext stand-ins, sample account); docs/screenshots.ts, docs/movie*.ts (movies, kit in docs/movie/)
```

## How it fits into HubSpot

- **App definition:** `hubspot-project/` is a HubSpot developer project (`hsproject.json`, platform version 2026.09) with one app, `src/app/app-hsmeta.json`: `auth.type: oauth`, the redirect URLs (the Railway URL and `http://localhost:8080` for development), `requiredScopes` `oauth` + `content`, `optionalScopes` for the knowledge base (read, write and, for *Publish translations right away*, publish), distribution `marketplace` (installable from its install URL before it is listed). The *Upload HubSpot app* workflow uploads it (see *Registering the app in HubSpot*); the client ID and secret are then on the app's *Auth* tab. The scopes in the install URL (`HUBSPOT_SCOPES`, `HUBSPOT_OPTIONAL_SCOPES`) must match the file.
- **OAuth 2** (authorization code): `/oauth/start` redirects to `https://app.hubspot.com/oauth/authorize` (`client_id`, `redirect_uri=APP_URL/oauth/callback`, `scope`, `optional_scope`, `state`); the callback exchanges the code at `POST https://api.hubapi.com/oauth/2026-09/token` and reads the account from `POST /oauth/2026-09/token/introspect` (`hub_id` = the account's key in the database, `hub_domain` shown in the app, `scopes`: the knowledge base is offered only with `cms.knowledge_base.articles.write`). The user's e-mail address isn't stored. The `state` is a random value in a signed, short-lived cookie.
- **Tokens:** access tokens live 30 minutes. `TokenManager` refreshes one that is due within a minute before the request (`grant_type=refresh_token`), and `HubSpotClient` forces one refresh after a 401 and repeats the request. Refreshes of the same account share one request. A refused refresh token (`invalid_grant` / `BAD_REFRESH_TOKEN`: the app was uninstalled) clears the tokens; the account has to connect again. Tokens are written only by `Store.saveTokens()`, so a settings save never puts back an older token; clearing them also records `Account.disconnectedAt` (the first time), new tokens remove it.
- **Stored secrets:** `Secrets` (`src/store/store.ts`) encrypts tokens and API keys with AES-256-GCM as `v2:<key id>:iv:tag:data`. The first key of `encryptionKeys(config)` encrypts (`APP_ENCRYPTION_KEY`, else the client secret); every key decrypts (then `APP_ENCRYPTION_KEY_PREVIOUS`, then the client secret, which versions before 1.5 used when `APP_ENCRYPTION_KEY` wasn't set; `v1:` values have no key ID and are tried with every key). `PostgresStore.migrate()` re-encrypts values that aren't on the current key, so changing a key is: put the old one into `APP_ENCRYPTION_KEY_PREVIOUS`, set the new one, restart. A value no key opens is logged (never the value) and read as empty, but never erased: `Secrets.unreadable()` tells it apart from an empty value. `reencrypt()` leaves it as it is; `accountStates()` reports such tokens as `unreadable`, and the daily install check leaves those accounts alone (no refresh, no `saveTokens(null)`, no deletion clock) and logs which variable brings them back; an API key no key opens is marked `Account.apiKeyUnreadable` (read only, never stored), and `saveAccount()` keeps the stored value unless a new key was entered or the key was removed with *Remove the saved key* (the link next to the key field; `public/app.js` asks, then submits the form with `removeKey=1`). Such accounts read as not connected (HubSpot) and without a key (Supertext) until the old key is set in `APP_ENCRYPTION_KEY_PREVIOUS`.
- **Limits and headers:** request bodies up to 1 MB (`MAX_BODY_BYTES`, `src/auth/limits.ts`; the import has its own 10 MB); per account, *Test connection* 10 times and starting translations 30 times a minute (`RateLimiter`, in memory: one instance), and at most `MAX_RUNNING_JOBS` (5) translations running or waiting at once (counted in `startJob()` before anything waits); over a limit: HTTP 429, *Too many requests*. HSTS (`max-age=31536000`) over HTTPS; `Permissions-Policy` (`PERMISSIONS_POLICY` in `src/app.ts`) turns off browser features the app doesn't use. The container runs as the `node` user.
- **Uninstalls:** HubSpot doesn't notify apps of an uninstall (no webhook event for it, November 2026), but it revokes the refresh token. `scheduleInstallChecks()` (`src/hubspot/installs.ts`, started by `server.ts`) runs `checkInstalls()` a minute after the start and then every 24 hours: it refreshes every connected account's token (a refused one sets `disconnectedAt`) and deletes the data of accounts disconnected for `DELETE_AFTER_DAYS` (30). Accounts whose tokens no configured key opens are not refreshed or marked disconnected: the first run that finds them records `Account.unreadableSince` (`Store.setUnreadableSince`), each run logs them, and their data is deleted after `DELETE_UNREADABLE_AFTER_DAYS` (90) if the key never comes back. Once the tokens open again, the clock is cleared and the usual rules apply. One instance, so the timer runs once. *Disconnect* calls `uninstallApp()` (`DELETE /appinstalls/2026-09/external-install` with the account's token: the app leaves *Connected apps*, HubSpot emails the admins) and deletes the data even if that call fails. The stand-in implements the endpoint (it revokes the tokens).
- **Sessions:** a signed cookie (HMAC-SHA256) with the account ID, the HubSpot user who logged in (`user_id` and `user` of the token introspection) and the account's session epoch (`Account.sessionEpoch`, random, set on the first connect); the tokens stay in the database (encrypted). A session lasts `SESSION_DAYS` (7) and is never extended: then the person goes through OAuth again, which HubSpot only allows while they have access to the account (removed users lose access within 7 days). `current()` checks the epoch, so *Disconnect* (which deletes the account) ends every earlier session, also after connecting again. *Log out* (`POST /logout`) clears this browser's cookie; a cookie that no longer works shows *Your session has ended*. `Job.startedBy` is the session's HubSpot login (History shows *Started by …*). Form posts and API calls carry a CSRF token derived from the session cookie. Every response carries a strict Content-Security-Policy (`CONTENT_SECURITY_POLICY` in `src/app.ts`: scripts, styles, fonts and requests only from the app itself, images also from `https:` and `data:`, no plugins, `base-uri 'none'`, forms only to the app, `frame-ancestors 'none'`); the pages have no inline scripts or styles, so keep it that way. Violations are reported to Supertext Plugin Health (`report-uri`/`report-to`, `Reporting-Endpoints`, `CSP_REPORT_URL`), which lists them on its *CSP reports* page; only page paths and blocked origins are kept there. `tests/security.test.ts` checks the policy and the thumbnails. `/.well-known/security.txt` (RFC 9116, `securityTxt()` in `src/app.ts`) names where to report a vulnerability: GitHub's private vulnerability reporting and support@supertext.com, with `SECURITY.md` as the policy; move its `Expires` date forward every year (the monthly security check reminds). Over HTTPS the cookie names carry the browser-enforced prefixes (OWASP ASVS V3.3.1): `__Host-st_session` and `__Host-st_locale` (Secure, Path=/, no Domain) and `__Secure-st_oauth_state` (Path=/oauth); over plain HTTP (local runs, the smoke test and ZAP) the names have no prefix. *Log out* and *Disconnect* also send `Clear-Site-Data: "cache", "storage"` (ASVS V14.3.1).
- **API calls:** `https://api.hubapi.com/…` with `Authorization: Bearer <token>`. HTTP 429 (HubSpot's per-10-seconds limit) is retried up to 4 times like Supertext's (`Retry-After`, else 1/2/4/8 s). Errors become `HubSpotError`s with codes the UI translates (`hubspotAuth`, `hubspotForbidden`, `hubspotNotFound`, `hubspotRateLimited`, `hubspotUnavailable`, `hubspotHttp` …); HubSpot's own `message` is shown untranslated.

## HubSpot APIs

HubSpot's date-based versions: `2026-09` (the current GA version) for OAuth, pages, blog posts and emails; the knowledge base API is only in beta (`2027-03-beta`, Service Hub Professional+). Constants `API_VERSION` and `KB_API_VERSION` in `src/hubspot/client.ts`.

| Kind | List / read | Draft | New language version | Remove (clean-up) |
| --- | --- | --- | --- | --- |
| Website pages | `GET /cms/pages/2026-09/site-pages`, `…/{id}` | `GET`/`PATCH …/{id}/draft` | `POST …/site-pages/multi-language/create-language-variation` (`id`, `language`, `primaryLanguage` if the page has none) | `DELETE …/{id}` (archives) |
| Landing pages | `…/landing-pages` | same | same | same |
| Blog posts | `GET /cms/blogs/2026-09/posts`, `…/{id}` | `GET`/`PATCH …/{id}/draft` | `POST …/posts/multi-language/create-language-variation` (`id`, `language`) | `DELETE …/{id}` |
| Marketing emails | `GET /marketing/emails/2026-09`, `…/{id}` | `GET`/`PATCH …/{id}/draft` | `POST …/clone` (`id`, `cloneName`, `language`) | `DELETE …/{id}` |
| Knowledge base | `GET /cms/knowledge-base/2027-03-beta/articles`, `…/{id}` | `GET`/`PATCH …/{id}/draft` | `POST …/articles` with `knowledgeBaseId` (the primary's; required), `language`, `translationOfId`, the content, `path` (no `tagIds`: tags belong to one language, the original's are refused for another) | `PATCH …/{id}` `{archived: true}` (deletes) |

Lists: `limit=100&sort=-updatedAt&archived=false`, cursor `paging.next.after` (HubSpot returns at most 100 per page; the stand-in too). Language versions (`ContentSummary.translations`): HubSpot's `translations` of the item (a map keyed by language for pages and posts; a list for articles, both read), without the item itself; items with `translatedFromId` / `translationOfId` are versions and aren't listed. Email copies are recorded by the app (`translations` table) since HubSpot doesn't link them.

## The Translate page's list

`catalog.ts` loads every item of the open kind from HubSpot (`listAllItems`: pages of 100, most recently updated first, up to `MAX_LISTED` = 5,000; past that the page says only the most recent are listed) and keeps the list per account and kind for a minute (`CATALOG_TTL_MS`, in memory: one instance). Language versions and email copies the app made are left out; the versions per language come from HubSpot's `translations` (emails: the app's records, read every time). The page then searches (`?q=`: every word in the name, slug or ID, any case), filters (`?show=missing`: items without a version in at least one of the account's languages, `?show=complete`) and pages (`?page=`, 50 per page, as many as one batch) in the app, without asking HubSpot again. A job's end forgets the account's list of that kind (`JobDeps.onChanged`), and *Reload the list* (`?refresh=1`) loads it again at once. Ticked items are only those on the current page (the box in the table header ticks the whole page); the browser counts them and refuses more than 50 before sending.

## How a translation runs

1. **Start:** `POST /api/jobs` with `kind`, `itemIds` (1 to `MAX_BATCH` = 50 items of that kind; `itemId` for one item still works) and languages (only languages of the settings). More than 50 is refused with `tooMany`. A job waits for the jobs still running for any of its items, so one item is never translated twice at once. The items run one after the other, each into all languages; one `ContentLinks` serves the whole batch, so a later item's links point to the versions made for earlier ones and earlier ones waiting for a later item are fixed when it is translated. Results are stored per item and language (`JobItem.itemId`; `Job.itemIds` and `Job.titles` for batches). When the job ends the page reloads with `?job=<id>`, which shows that job and ticks its items again.
2. **Checks** (`jobs.ts`): the item exists, isn't a language version itself or an email copy the app made (`isTranslation`), and has a language (pages, posts: the item's, else *Language of your content*; else `noSourceLanguage`).
3. **Segments** (`content.ts` → `extractItem`, `extract.ts`, `rich-text.ts`), from the item's **draft**:
   - pages: `name`, `htmlTitle`, `metaDescription`, `featuredImageAltText`; posts also `postBody`, `postSummary` (HTML); emails: `subject`, `content.widgets`/`widgetContainers`, `content.plainTextVersion` (one segment per line), `webversion.title`/`metaDescription`; articles: `title`, `subtitle`, `metaDescription`, `body` (HTML);
   - module data (`widgets`, `widgetContainers`, `layoutSections`) is walked: a string is text only under a text field's name (`TEXT_KEY`: `html`, `text`, `title`, `heading`, `button_text`, `alt`, `caption`, … and names ending in `_text`, `_title`, `_heading`, `_html`, `_description`, `_alt` …; the preview text's `value`); keys such as `name`, `label`, `type`, `path`, `src`, `href`, `url`, `css`, `styles`, `form_id` are never walked into; addresses, colours and file names are left alone. HTML fields are split by paragraph;
   - HTML: a *text block* is the innermost element with letters and no block-level element inside (p, h1–h6, li, td, div …); its inner HTML is one segment, so a whole paragraph with its `<b>`, `<a href>` travels as one `data-st-id` (the shared rule). Loose text between blocks and `alt`/`title` attributes are plain segments. `style`, `script`, `code`, `pre` and anything with `translate="no"` or class `notranslate` are left alone.
4. **HubL** (`{{ … }}`, `{% … %}`, `{# … #}`) in text becomes `<span data-hs="N" translate="no">{{ … }}</span>` placeholders (numbered per segment, carrying the tag's own text) and is put back after translation. Only the number counts when it comes back; the text inside is ignored, and empty placeholders (older export files) still work. With empty placeholders, Supertext's AI dropped the space before a token and moved the comma after it into the next paragraph (*Hallo{{ contact.firstname }}* / *, Die Blätter …*, seen on a real account on 26 November 2026), so the placeholder now reads like the token, and `restore()` puts back a space the original had next to a tag where the translation glued it to a word. The live E2E test checks both. If a segment comes back with a placeholder missing or doubled, nothing is written for that language (`hublTags`). HubL in attributes isn't touched.
5. **Supertext** (through the SDK's `translateTexts`): all segments of the language as HTML fragments, packed into one document (several above 900,000 characters); source = the item's language as a bare Supertext source, target = the language's Supertext code, `politeness` from the form of address. If a segment doesn't come back, nothing is written (`incomplete`). Every segment is checked before anything is written to HubSpot.
6. **Version:** an existing version (HubSpot's `translations`; for emails the app's record, if the copy still exists and is a draft) gets its draft updated with *Update existing versions* (ticked by default on the Translate page; the API's `overwrite` is false unless sent), or is kept when it is unticked. Otherwise a new one is made **before** translating (`create-language-variation` or `clone`), so a version HubSpot refuses (a blog without that language: HubSpot's 400 *Blog does not have a variation for language fr-ch* becomes `blogLanguageMissing`) costs no Supertext translation. Then the segments are translated and checked, and the version's draft is written with `PATCH …/draft` (the whole module objects and, for emails, the whole `content` object, so styles and layout stay). If translating or writing fails, the new version is removed again (archived). Articles are created with their content in one call, after translating. Nothing is published unless the account turned on *Publish translations right away* (step 10).
7. **Address** (*Translate the addresses (URLs) of new versions*, `Account.translateUrls`, on by default): for a version the app has just made, the last part of the original's address (pages and posts: `slug`, articles: `path`) travels as words in the same Supertext request (`about-us` → "about us"), comes back as an ASCII slug (`slug.ts`: German umlauts written out, other accents dropped, at most 80 characters) and replaces the last part of the version's own address, keeping HubSpot's prefix (`de-ch/blog/…`). HubSpot gives a page or post variant the original's slug with the language in front (`de-ch/about-us`, seen 26 November 2026) and an article translation the original's path; `PATCH …/draft` with a new `slug`/`path` changes the address (also seen). The address is written in a separate `PATCH`, so a refused one (taken) leaves the version with the original's. Existing versions, emails, imported files and languages whose words don't fit in ASCII (Japanese, Russian …) keep their address.
8. **Links** (*Point links to the translated pages, posts and articles*, `Account.translateLinks`, a beta, off by default; `links.ts`, one `ContentLinks` per job): the account's website pages, landing pages, blog posts and (with the scopes) knowledge base articles are read once per job (100 per page: `url`, `language`, `translatedFromId` / `translationOfId`), plus the addresses the app pointed links to before (`content_links.href`), since a version's draft address isn't in the list until it is published. Every link in the translated fields (`<a href>` in HTML; HubSpot's link fields `{ href, type, content_id }` in modules, with `content_id` updated; emails' whole `content`) that points to one of these items (full address on one of their hosts, or relative; matched by path) is pointed to that item's version in the language: its **draft's** address (articles: `url`; pages and posts: the host with the draft's `slug`), keeping relative/full, query and anchor. Every such link is stored in `content_links` (account, kind, item, language, target kind, target original, `translated` / `waiting` / `kept`, href; `Store.saveLinks` replaces an item's rows except `kept`). After writing a version, the app fixes the drafts in that language that wait for its original (`waitingFor` → `recheck`: only the link fields per kind, `PATCH …/draft` with the changed top-level fields). `/links` (the *Links* tab in the top bar) lists all links (filter by status, 50 per page, titles from the drafts), *Keep the original link* / *Wait for the translation* switch a link between `kept` and `waiting`, *Update links now* rechecks every translation with waiting links. A link problem never fails the translation (logged, links left as they are).
9. **Errors:** Supertext authentication and limit and HubSpot authentication/permission stop the job (`FATAL`). Item problems (`itemMissing`, `isTranslation`, `noSourceLanguage`, an unsupported source language) stop a single-item job as before; in a batch they fail every language of that item (shown once in its row) and the next item runs. Anything else (e.g. a blog without the language's variant, `INVALID_LANGUAGE_PAIR`) fails only that language. Jobs still running when the app restarts are marked *interrupted* on the next start.

10. **Publishing** (*Publish translations right away*, `Account.publishTranslations`, off by default; `publishMode` and `published()` in `translate.ts`, `publishDraft` in `content.ts`): after a version is written (created or updated, address and links included; not when kept), `POST …/{id}/draft/push-live` makes its draft the live content. On a real account (27 November 2026) that leaves a page or post that was never published a draft, so such a version is then scheduled with `POST …/schedule` (`{id, publishDate}`) `PUBLISH_DELAY_MS` (15 s) ahead: HubSpot refuses a date that isn't in the future (*publishDate must be in the future*). It goes live a few seconds later (seen: *SCHEDULED*, then *PUBLISHED*). HubSpot's own checks apply: a blog post needs an author (*Scheduled or published blog posts must have an author*) and a featured image or *featured image* turned off (*… must have a featured image*). Articles are published by push-live and need the optional scope `cms.knowledge_base.articles.publish`; without it `publish` is `'noScope'` and the result gets `publishError` `kbPublishScope`. Never for emails (`canPublish`): a marketing email can't be published without sending it. Publishing never fails the translation: a refusal is stored as `JobItem.publishError` (*Saved as a draft, not published: …* with HubSpot's message) and `published: true` marks success (*New version (published)*, *Updated and published*). Imported translation files follow the same setting. With link updates on, `ContentLinks.recheck` publishes a version whose links it fixed only if that version is already live. The stand-in mirrors push-live, the schedule checks and the author/featured-image rule, but publishes a scheduled item at once.

## Images in translations

`images.ts` keeps localized screenshots on updates. An image *slot* is where an image sits in the fields a translation writes: an `<img>` in an HTML string (`postBody#0`, `widgets.rich_text.body.html#2`: the field's path and the image's index in it) or one of HubSpot's image field objects (a `src` plus `alt`/`width`/…, keyed by its path). Every write stores the version's record (`Store.saveImages`, table `version_images`: account, kind, version, language, original, `images` JSON of `{slot, originalSrc, src, status, reason}`). On an update (`mergeImages`, before `PATCH …/draft`), per slot of the translated values, with the version's current draft:

| Record / draft | Result |
| --- | --- |
| original unchanged, version has its own image | its own kept (whole `<img>` tag or object, with the new alt text): `own` |
| original changed, version still had the old original | the new original: `same` |
| original changed, version had its own | the new original: `check` (`originalChanged`) |
| still `check` and unchanged since | stays `check` |
| no record (written before 1.4), version's image differs | its own kept: `check` (`noRecord`) |
| the version's slots don't match the record (images added or removed by hand) | the originals; those that change `check` (`layoutChanged`) |
| a slot new in the original | the original's: `same` |

New versions are recorded with every image `same`. `JobItem.imagesToCheck` counts `check` slots (shown as *1 image to check*, linking to `/images?status=check`). `GET /images` (*Links/Images → Images*, the same tab as `/links`) lists every recorded image, *To check* first, 50 per page, filtered by status, with thumbnails (only `https:` addresses; anything else, such as a `javascript:` address planted in the content, is shown as text) and the version's draft title. `POST /images/checked` (*Mark as checked*) reads the version's draft and sets the slot to `same` or `own` with the image it has now. Fields the app doesn't write (a post's `featuredImage`, templates) keep their own images anyway.

## History

`GET /history` (the *History* tab) lists the account's jobs newest first, 50 per page (`?page=`), filtered by kind (`?kind=`) and outcome (`?outcome=problems`: stopped, or a language that failed; `?outcome=running`), with the total. `Store.findJobs` does it (Postgres: `data->>'kind'`, `status`, `data->'items' @> '[{"state":"failed"}]'`, `LIMIT`/`OFFSET` on the `(account_id, created_at)` index; checked against a real Postgres 16). Each row (`JobRows`, also under *Recent translations* on the Translate page, the last 5) links to `GET /history/<id>`: the job's panel with all results (polled while running) and a link to the Translate page with that job (`/?kind=…&job=…`). The Translate page's job panel shows the latest job of the open tab (`findJobs` with `kind`, limit 1), not of another kind. Jobs are kept until the account is disconnected.

## Translation files (export and import)

*Export for translation* (a section of the Translate page, `POST /api/export`, JSON body like `/api/jobs` plus `format`, answered with the file) and *Import translation* (its own page, `GET`/`POST /import`, multipart with `csrf`, `file`, `includeChanged`, `overwrite`) use the SDK's `TranslationFiles` (SDK 0.5.0, imported from `supertext-sdk`, not `supertext-sdk/v1`: it doesn't call the API). The glue is `src/translation/files.ts`:

- **Segments:** the item's extraction (`extractItem`), now with a stable `key` per unit (`Extraction.keys`): the field path (`htmlTitle`, `widgets.rich_text.body.html.0` for the first text of an HTML field, `content.plainTextVersion.3` for a line, `layoutSections.dnd_area.rows.0.0.params.html.0`, `webversion.title`); a repeated path gets `~2`. Every segment goes into the file as HTML (`html: true`), so the HubL placeholders `<span data-hs="N"></span>` become protected inline codes in XLIFF.
- **Job metadata:** `plugin` = `HubSpot-Supertext-Translation`; `sourceLanguage` = the item's language as a Supertext source, `targetLanguage` = the language's Supertext code (`resolvedTarget`), else the HubSpot code, so a language without a Supertext code can still be exported.
- **Reference format:** `<HubSpot account ID>:<kind>:<item ID>:<language>` (HubSpot code), each part URI-encoded, e.g. `48210377:site-page:101:de-ch` (`formatReference`/`parseReference`). A file from another account is *not found*.
- **Export:** `prepareItem` (the same checks as a job: exists, not a language version, has a language), XLIFF = one job per language, HTML = exactly one; file name `hubspot-<item ID>[-<language>].xlf|.html`.
- **Import:** the body is read with a 10 MB limit (`Content-Length` and while reading; nothing is stored), `TranslationFiles.read`, then per job: `plugin` must be ours (`fileOtherSystem`), the reference must parse and name this account (`fileNotFound`), the language must be one of the settings' targets (`fileNoLanguage`), `prepareItem` loads the item (`itemMissing` → `fileNotFound`). `importTranslations` with the item's current segments; `ok` results (and `source_changed` with *Also import …*) are checked with `segmentResult` (HubL placeholders exactly once, else counted as invalid). With nothing to import nothing is written. Otherwise `existingVersion` decides as in a job (kept without *Update existing versions*), and `translateItem` runs with `produce` instead of Supertext: imported texts, else the existing version's own segment at the same key (if its HubL matches), else the original, so the version is made, written and removed on failure exactly as for an API translation, and recorded with `saveTranslation`.
- The result per job: `state` (`created`/`updated`/`kept`), `targetId`, the counts, or an `error` (`ErrorInfo`), rendered by `views/import.tsx`.

## Expert review (platform API)

Supertext's *fused* file service (API v2): the AI translation, checked and corrected by a Supertext expert (*Expert review* in the UI); a briefing orders *Optimisation*, none *Verification*. Offered on the Translate page (`#review-section`) and through the API only when the account uses the platform API (`usesClassicApi` false) and has a key. Glue: `src/translation/reviews.ts`; Supertext calls in `SupertextClient` (`quoteReview`, `orderReview`, `reviewStatus`, `downloadReview`, `createReviewWebhook`, `deleteWebhook`; `reviewNeedsPlatform` with the Classic API).

- **File:** the items' segments exactly as for a translation file (`fileSegments`), keyed `<item ID>/<field path>`, in one HTML file per source and target language (`TranslationFiles.exportHtml`, reference `review:<account>:<kind>:<language>`).
- **Quote and order:** the page asks for the price by itself (`public/app.js`, 600 ms after the items, the languages or *Optimise your review* change; a newer answer wins). `POST /api/reviews/quote` (`{kind, itemIds, languages, optimise}`, CSRF header, its own rate limit of 60 a minute) → `quoteReview` (`quoteFusedFile` per file). With `optimise` and no briefing yet, Optimisation is priced with `PRICING_BRIEFING`, which is never ordered: `POST /api/reviews` takes the briefing written by then (`{token, briefing}`) and refuses an optimised order without one (`reviewNeedsBriefing`, the quote stays valid). The files wait in memory under a random token for an hour, for the HubSpot user who asked (one instance, like the jobs). `placeReview` deletes the token first (one order per quote), `orderFusedFile` per file, a `Review` per order (table `reviews`), then `ensureWebhook`. An item with a review on its way into a language is skipped (`reviewOpen`).
- **Webhook:** `ensureWebhook` registers `translation.fused_file.completed` / `.failed` at `<APP_URL>/webhooks/reviews/<account ID>` once per address and key (tag: SHA-256 prefix of the key), only for public https addresses (`isPublicUrl`); the secret goes into `review_webhooks`, encrypted like the tokens (`Secrets`). `POST /webhooks/reviews/:accountId` (public) verifies the Standard Webhooks signature with the SDK's `verifyWebhook` and checks the review named by `translation_id` (`checkReview`, in the background); nothing from the call is written.
- **Check and write-back:** `checkReview` asks `getFusedFileStatus`; on `completed` it downloads the file and writes each item with `writeImported` (the import path of translation files: `importTranslations` against the item's current segments, `source_changed` included, overwriting, publishing per the settings), once (`checking` guards against a webhook and *Update status* at the same time). `failed` stores Supertext's reason. `POST /reviews/check` (History → *Update status*, CSRF form field) checks every open review. No polling.
- Tests: `tests/reviews.test.ts` against the stand-in (`tests/standin/supertext.ts`: fused quote, order, status and file, webhooks, `signedEvent`). Not in the live E2E run (paid).

## Interface languages

English, German, French and Italian. HubSpot doesn't pass the user's language to outside pages (only to UI extensions inside HubSpot), so the app follows the browser's `Accept-Language`, unless *Settings → Interface language* chose one: that choice is per browser, not per account (cookie `st_locale`, a year; *Automatic* deletes it), so colleagues sharing an account each keep their own. The connect page offers the four languages as links (`?lang=`, which sets the same cookie). If the browser asks for none of the four, the pages are in English. Strings live in `src/i18n/{en,de,fr,it}.ts`; `en.ts` defines the keys and the others are typed `Messages`, so a missing key fails `npm run typecheck`, and `tests/i18n.test.ts` checks keys, placeholders, URLs, "Supertext" and "HubSpot". **Every new or changed string gets all four languages in the same commit**, formal address (Sie, vous, Lei) and HubSpot's own terms (Website-Seiten, Landingpages, Blogbeiträge, Marketing-E-Mails, Wissensdatenbank; pages de destination, e-mails marketing, base de connaissances; landing page, e-mail di marketing, knowledge base), French narrow no-break space before `? ! : ;`. Language names come from `Intl.DisplayNames`. Errors are `LocalizedError`s (English message for logs, `code` → `error.<code>`).

## Look and feel

The pages follow supertext.com: the deep-green header bar (`#003230`, rounded bottom corners) with Supertext's mint logo (`public/supertext-logo.svg`, the website's own SVG), the warm off-white background (`#f7f5f3`), deep-green text and outlines, mint (`#78ffaf`) for the main action, the active tab and finished translations, light grey lines (`#dfe1df`), and pill-shaped buttons and filters. Text is set in Inter, bundled in `public/fonts/` (variable font, Latin and Latin Extended; SIL Open Font License in `Inter-LICENSE.txt`), so no font is loaded from elsewhere. Supertext's heading font (ABC Ginto Nord) is licensed and not bundled; headings use Inter Bold. The colours are CSS variables at the top of `public/app.css`. The favicon is the logo's S mark on deep green.

## Supertext API protocol

Two APIs, chosen per account by **Classic API** (`Account.classicApi`, the checkbox under the API key):

- **Platform API** (API v2, opt-in: *Classic API* unticked): `https://api-platform.supertext.com/v1/`, workspace keys sent as `Authorization: Bearer st_live_…`, through the SDK's `supertext-sdk/v2`. `translateTexts` sends the segments as `POST translate/ai/text` requests of up to 10,000 characters (every segment of the app is HTML, so `tag_handling: html`; each one is still translated on its own), and a single segment longer than that through the file endpoint as an HTML document; HTTP 429 retries as with v1. The key check is `GET account`. Errors are Supertext's problem answers (`insufficient_credit` → `insufficientCredit`, `invalid_request` → `invalidRequest` with Supertext's `detail`, `authentication_failure` → `auth` …; `fromSdkV2` in `src/supertext/client.ts`).
- **Classic API** (API v1, the default), described below.

The Classic API is the default for every account: the live platform API doesn't keep links and lists reliably yet (November 2026: a linked phrase dropped with its link left on another word, a link doubled where a phrase is split, a `<li>` nested in a link in a list; `scripts/compare-links.mjs` in the SDK repository compares both APIs weekly). Accounts from before the setting have no `classicApi` in their JSON, which `usesClassicApi()` in `src/config.ts` reads as checked; a new account (the OAuth callback with no stored account) gets `classicApi: true`; saving the settings stores the choice. The two APIs have different keys: the stored key stays when the checkbox changes, so the key check shows *invalid* until the matching key is entered. *Test connection* sends the checkbox's current state (`classicApi` in `/api/test`) and checks a typed key or a changed checkbox without storing or reporting anything.

The Classic API: AI file translation API v1 at `https://api.supertext.com/v1/` (upload an HTML file, poll its status, download the translation, delete the file), handled entirely by the Supertext SDK: the `Supertext-Auth-Key` header (a pasted prefix is stripped), the multipart upload with a file part of type exactly `text/html`, HTTP 429 retries, polling every 2 s with a 3-minute timeout, the delete after every upload, the HTML packing (one `<div data-st-id="N">` per segment) and the language codes. See the SDK's [integration guide](https://github.com/Supertext/Supertext-API-SDK-Guide/blob/main/docs/integration-guide.md) and [API reference](https://github.com/Supertext/Supertext-API-SDK-Guide/blob/main/docs/api-reference.md).

`src/supertext/client.ts` creates one SDK client per account, v1 or v2 by `classic`, with the key and the base URL of the account's *Environment* (`Account.environment`: live, staging or testing; `API_URLS`, `environmentOf()` and `apiBaseUrl()` in `src/config.ts`; on live, `SUPERTEXT_API_ENDPOINT` and `SUPERTEXT_API_V2_ENDPOINT` replace it for stand-ins, while staging and testing always use their own addresses; the settings page shows the official address, never a stand-in's; the review service forwards to the live API only, so `forReview()` gets no review URL outside live), sends `HubSpot-Supertext-Translation/<version>` in the User-Agent, and turns the SDK's error codes into the app's (`authentication_failure` → `auth`, `quota_exceeded` → `limitExceeded`, `invalid_language_pair` → `languagePair`, `unsupported_language` → `unsupportedLanguage`, `unsupported_feature` → `unsupportedFeature`, `transport_error` → `unreachable`, `incomplete_response` → `incomplete` …). *Test connection* and the automatic key check are the SDK's cost-free `checkApiKey()` (`GET features` with the Classic API, `GET account` with the platform API; `Reporting.keyChecker(classic, environment)` gives Plugin Health the matching check and fingerprint). The key is the account's own (Settings, AES-256-GCM encrypted with `APP_ENCRYPTION_KEY`, else a key derived from `HUBSPOT_CLIENT_SECRET`), else the server's key (`SUPERTEXT_API_KEY` with the Classic API, `SUPERTEXT_API_KEY_V2` with the platform API), but only for the one account `SUPERTEXT_API_KEY_ACCOUNT` names (`serverApiKey()` in `src/config.ts`); every other account, and every account when `SUPERTEXT_API_KEY_ACCOUNT` is empty, needs its own key, so whoever installs the app can't translate on the server's key.

**Translation review** (`Account.reviewLanguages`, HubSpot codes, the checkbox per language under Settings → Languages; stored in the account's JSON, so existing accounts start with `[]` and need no migration): `jobs.ts` takes `supertext.forReview(account.reviewLanguages.includes(language))` for each language, a second SDK client with the same key, timeouts, fetch and User-Agent whose base URL is `SUPERTEXT_REVIEW_URL` (`Config.reviewUrl`, default `REVIEW_URL` in `src/config.ts`, the translation proxy of [Supertext Localization Review](https://github.com/Supertext/Localization-Review-Supertext-Translation)), created on first use. `translateSegments` uploads, polls, downloads and deletes with the same client, so a job is always collected where it was submitted. The proxy speaks the same API v1, forwards to the live Supertext API with the account's key, stores every segment per key and serves reviewers' corrections on the next upload, so nothing else changes in the app. The review service speaks API v1 only for now (its API v2 support is parked on the branch `api-v2` of Localization Review), so `forReview()` returns the direct client for accounts on the platform API, and the settings page says that Translation review needs the Classic API. `SUPERTEXT_REVIEW_URL=` (empty, or the same URL as the API) means `forReview()` always returns the direct client, and the settings page hides the column (saving then keeps the stored choice). The key check, *Test connection*, reports and file export/import never use the review service.

## Supertext SDK

All Supertext calls go through the [Supertext SDK](https://github.com/Supertext/Supertext-API-SDK-Guide) (`sdk/typescript`, npm name `supertext-sdk`, imported as `supertext-sdk/v1` for the Classic API and `supertext-sdk/v2` for the platform API), wrapped by `src/supertext/client.ts`. It isn't on npm yet, so it is a file dependency (`"supertext-sdk": "file:vendor/supertext-sdk"`): `vendor/supertext-sdk/` holds its built JavaScript and type declarations, a lean `package.json`, `LICENSE`, `COMMIT` (the SDK commit), `VERSION` and a `README.md` (SDK 0.5.0, commit `a47ca07`). The Docker image copies `vendor/` before `npm ci`. Never edit it: fix the SDK repository and copy it again:

```bash
scripts/vendor-sdk.sh                  # latest main of the SDK repository
scripts/vendor-sdk.sh <commit-or-branch>
SDK_DIR=/path/to/clone scripts/vendor-sdk.sh   # a local clone as it is
```

then `npm install`, run the tests and commit `vendor/`, `package-lock.json` and any app changes with a CHANGELOG entry. Same layout and script as the other npm plugins (e.g. Mailchimp, Directus).

## Supertext Plugin Health

[Supertext Plugin Health](https://github.com/Supertext/PluginHealth-Supertext-Translation/tree/main/plugin-health) (npm name `supertext-plugin-health`, 0.4.0, tag `plugin-health-v0.4.0`) sends the version reports and the API key check result to the Supertext Commando Center (`InstallationReporter`, `reportsEnabled()`; its ping answer isn't used, the app is hosted). `src/reporting.ts` passes it `SDK_VERSION` and a key checker built on the SDK. Like the SDK it is a file dependency from `vendor/supertext-plugin-health/`. Never edit it: fix it in PluginHealth-Supertext-Translation/plugin-health and copy it again:

```bash
scripts/vendor-plugin-health.sh <tag>                          # e.g. plugin-health-v0.4.0 (default: main)
PLUGIN_HEALTH_DIR=/path/to/clone scripts/vendor-plugin-health.sh   # a local clone as it is
```

The script inlines Plugin Health 0.4's `config.json` (the dashboard address) into the copied `index.js` as a constant, because its JSON import attribute isn't accepted everywhere.

## Language codes

Supertext accepts only the codes its `GET features` lists (the SDK's `Languages`): sources are bare (`en`); targets are regional only for de/en/fr/it/pt (`de-CH`, `en-US`, `pt-BR`), script for zh/sr (`zh-Hans`, `sr-Latn`), `gsw-u-sd-chzh`/`chbe`, and bare for everything else (`es`, `nl`, `nb`, `sl`). Anything else is HTTP 404 `INVALID_LANGUAGE_PAIR`.

**Defaults only where obvious (SDK 0.4.0).** HubSpot's content languages are lower-case codes, bare or regional (`LANGUAGE_CODES` in `src/translation/languages.ts`: `de`, `de-ch`, `fr-ca`, `zh-tw` …). Each account has its own **language mapping**, `Account.languageCodes` (HubSpot code → Supertext code), chosen per language on the settings page (*Supertext code*, a `<select data-combobox>` that `public/app.js` turns into a searchable combo box (ARIA combobox; the select stays in the form and is used as it is without script) of `Languages.targetOptions()` named with `Intl.DisplayNames` as *Name (code)*, the same language's codes first (`suggestedTargets`)). The dropdown preselects the saved code, else `Languages.suggestTarget(code)` (`suggestedTarget`: exact match, else the SDK default), else an empty *— choose —*; saving stores the code of every dropdown, accepted only if `Languages.matchTarget` finds it (in its exact form). There is no environment or config override: it is a hosted app with per-account settings. Codes saved before 0.4.0 stay as they are. One mapping serves both directions:

- **Target** (`supertextTarget` = `Languages.target(code, mapping)`): the mapping, else an exact match of the HubSpot code (`de-ch` → `de-CH`, `es`; case and `_`/`-` ignored), else the SDK default (`de` → `de-DE`, `en` → `en-US`, `fr` → `fr-FR`, `it` → `it-IT`, `pt` → `pt-PT`, `zh-cn`/`zh-hk` → `zh-Hans`/`zh-Hant`, `zh-tw` → `zh-Hant`, `sr` → `sr-Latn`, `es-mx` → `es`, `nl-be` → `nl`), else the SDK error `unsupported_language`. The job then fails that language with `unsupportedLanguage` and sends nothing for it; the other languages go on. `en-au`, `en-ca`, `fr-be`, `fr-ca` and `no` need a mapping; the settings page and the Translate page flag only those (`resolvedTarget` is null).
- **Source** (`supertextSource` = `Languages.source(code, mapping)`): the item's language (else the account's content language) through the mapping in its source form, else its bare language (`de-ch` → `de`, `en-us` → `en`), else `unsupported_language` (the whole job fails, nothing sent).
- **Politeness:** sent only where `Languages.supportsPoliteness(target)` is true; elsewhere nothing is sent.
- The HubSpot code itself (not the Supertext code) is what the language version gets in HubSpot.

The stand-in (`tests/standin/supertext.ts`) accepts only `Languages.TARGETS` (else 404 `INVALID_LANGUAGE_PAIR`) and refuses politeness where the target has none, like the live API.

## Commando Center

Version reports, the automatic API key check and the key status go to the Supertext Commando Center ([PluginHealth-Supertext-Translation](https://github.com/Supertext/PluginHealth-Supertext-Translation) → `docs/DEVELOPER.md` → *Report protocol*) through Plugin Health's `InstallationReporter` with the SDK's `checkApiKey()`. `src/reporting.ts` is the glue:

- **One installation per connected HubSpot account.** Site URL `https://app.hubspot.com/settings/<account ID>` (`siteUrl()`: an account may host several websites or none; the hub ID is stable and not personal), plugin `HubSpot-Supertext-Translation` with the version from `package.json`, system `HubSpot` without a version, runtime Node.js and `SDK_VERSION`. A hosted app: **no ping endpoint and no `callbackUrl`**.
- **State:** Plugin Health's `ReporterState` JSON in `Account.reporter` (the `data` JSONB of `accounts`). Only `Store.saveReporterState()` writes it; `saveAccount()` keeps the stored one. Calls are serialized per account.
- **When:** `afterSettingsSaved` after `POST /settings` (awaited; the result is shown under the API key with the center's messages, `keyCheck.*`); `onRequest` in the background on `GET /`, `GET /settings` and `POST /api/jobs`; `authenticationFailed` when a translation gets 401/403; `testConnection` on *Test connection* with the saved key (a typed, unsaved key is only checked).
- **Setting:** `Account.versionReports` (*Send version information to Supertext*, on by default), combined with `SUPERTEXT_VERSION_REPORTS` (`0` turns it off for every account and disables the checkbox). Off: nothing is sent; the key check still runs.
- **Send configuration:** *Settings → Supertext support* → *Send configuration to Supertext* (a button of the separate form `#config-form`, `POST /settings/configuration` with the session's CSRF token, back to `/settings?config=sent|off|failed`) runs `Reporting.sendConfiguration()`: Plugin Health's `sendExtensions()` with an empty list (a hosted app has no plugins of its own) and, through the reporter's `languages` function, the account's source language and targets with the Supertext codes they are sent as (`null` without one). It sends even within the hour after a failed report and nothing with version reports off. Plugin Health ≥ 0.4.
- **Never breaks anything:** `Reporting.run()` catches everything; reports time out after 3 s and wait an hour after a failure. The key is never logged or sent.
- **Tests never reach the live center:** `SUPERTEXT_REPORT_URL` points at the stand-in in `tests/helpers.ts`, `scripts/smoke.sh` and the screenshot script.

## Local development

Requirements: Node.js 22.12+. No HubSpot account needed for most work: the stand-ins answer like HubSpot (install page, OAuth and the content APIs above) and Supertext for a sample account (`tests/standin/seed.ts`: a Swiss chocolate shop with two website pages — one without a language —, a landing page with a personalization token and a form, a blog post whose blog has German and French (Switzerland) variants but no Italian one, a draft and a sent marketing email, and a knowledge base article; `samples.json` holds human translations of their texts into German, French and Italian).

```bash
npm install
npm run standin            # stand-in HubSpot :8766, stand-in Supertext :8765 (Classic API), :8767 (platform API)
HUBSPOT_CLIENT_ID=standin HUBSPOT_CLIENT_SECRET=standin-secret \
HUBSPOT_APP_BASE=http://127.0.0.1:8766 HUBSPOT_API_BASE=http://127.0.0.1:8766 \
SUPERTEXT_API_ENDPOINT=http://127.0.0.1:8765/v1/ SUPERTEXT_API_KEY=any \
SUPERTEXT_API_V2_ENDPOINT=http://127.0.0.1:8767/v1/ SUPERTEXT_API_KEY_V2=st_live_any SUPERTEXT_API_KEY_ACCOUNT=48210377 npm run dev
# open http://127.0.0.1:8080 and click Connect HubSpot (the stand-in approves at once)
```

Without `DATABASE_URL`, everything lives in memory. Against real HubSpot you need the uploaded app (above) with `http://localhost:8080/oauth/callback` among its redirect URLs, and `APP_URL=http://localhost:8080`.

### Looking at a real account

```bash
HUBSPOT_TOKEN=<token> npm run hubspot:probe                  # a few items of each kind, languages, versions
HUBSPOT_TOKEN=<token> npm run hubspot:probe -- site-page <id>   # the segments the app would send for that item
```

Read-only: nothing is written to HubSpot or sent to Supertext. A legacy private app token with the `content` scope (plus the knowledge base scopes) works, as does an OAuth access token.

## Tests

```bash
npm test             # Vitest: rich text and HubL, module walker, HubSpot items, sessions, the app's SDK layer, languages, reporting, i18n, full flow
npm run typecheck
npm run build
bash scripts/smoke.sh   # after build: the built app against the stand-ins
```

The protocol itself (multipart, retries, polling, packing, language codes, error mapping) is tested in the SDK repository against its shared test vectors. `tests/supertext.test.ts` covers the app's layer: error mapping, User-Agent, and `forReview` (all four calls to the review URL with the same key and User-Agent, one review client, none without a review URL or with the API's own URL).

`tests/files.test.ts` covers translation files through the app against the stand-ins: the reference format; export (keys, mapped languages, HubL as codes, HTML with one language, no Supertext call); import (a new variant written as a draft, HubL lost → not imported, existing versions kept or updated with their own text where nothing is imported, `source_changed` only with the option, other system, other account, unknown item, missing language, unreadable and too large files, session and CSRF). `scripts/smoke.sh` also exports the landing page as XLIFF and imports it.

`tests/flow.test.ts` runs the whole app (`createApp`) against the stand-ins with an in-memory store: OAuth and scopes, every kind (variants with modules, layout sections and HubL, primary language, blog without the language's variant, email copies and a sent copy, article translations, the knowledge base without its scopes), kept and updated versions, unmapped languages, Translation review (a ticked language goes to the review service for all four calls while the others go directly; an empty `SUPERTEXT_REVIEW_URL` turns it off; the default is Supertext's review service), token refresh and a revoked refresh token, disconnecting (with the uninstall in HubSpot), an uninstall noticed by the daily check and the data deleted after 30 days (kept when the account connects again), the server's key limited to one account, the Commando Center events.

## Screenshots

```bash
npm run docs:screenshots   # Playwright, 1× scale, into docs/images/
```

`tests/docs/screenshots.ts` starts the stand-in HubSpot and the app in-process, with *Classic API* ticked as in a new installation. With `SUPERTEXT_API_KEY` set (CI: the secret) the app uses the real Supertext API, so the images show real translations: the script types the key into the settings' password field (never shown) and points the review service at the API itself, so *Translation review* languages are translated for real without involving the review service; real translations can differ a little between runs, so the weekly run commits new images now and then. Without the key the Supertext stand-in translates (also as the review service, so nothing reaches the live one). Version reports always go to the stand-in (`SUPERTEXT_REPORT_URL`). The script connects through the stand-in's OAuth and captures the app's pages (connect, settings, translate page, results, list afterwards, update warning, email results, German UI, the export section, the import form and its summary: the landing page exported as HTML, filled with the sample German and imported). It also checks that every page fits a 390 px phone screen and fails if one is wider. Editor links point at app.hubspot.com, never at the stand-in. Regenerate them in the same commit as any UI change they show. Chromium: Playwright's own (`npx playwright install chromium`) or `CHROME=/path/to/chrome`. Screenshots of HubSpot's own screens (language settings, a translated variant in the page editor) follow from the demo account.

## Demo movie

`docs/images/demo.gif` (at the top of the README) is recorded by `tests/docs/movie.ts` with Supertext's shared movie kit (`tests/docs/movie/movie-kit.mjs`, its types in `movie-kit.d.mts`, and `assets/`: intro and outro cards, caption bar, cursor, cuts the waiting time; Inter under the SIL OFL, `assets/fonts/Inter-LICENSE.txt`). Like the screenshots, it starts the stand-in HubSpot and Supertext APIs and the app in-process (`tests/docs/movie/env.ts`; the Supertext stand-in holds its status answers for 2.5 s so the waiting state is visible, and the movie cuts the wait), connects and saves the settings off camera, then shows, with a spoken line for every step (the GIF is silent): the website pages with *About us* in English, the page picked, German kept and French (Switzerland) unticked, *Translate into 1 language with Supertext AI*, the waiting state, the result (*New version (draft)*, *Open in HubSpot*) and the list with the page translated into German. HubSpot's own editor isn't shown (the stand-in has no UI): editors open the draft there.

```bash
pip install piper-tts      # the voice (once)
npm run docs:movie         # CHROME=/path/to/chrome as for the screenshots; MOVIE_PORT (default 8797)
```

The MP4 is narrated with [Piper](https://pypi.org/project/piper-tts/) (`pip install piper-tts`): the kit's `say()` speaks each step's line, shows its caption and holds until the line is finished; the time spent making the speech is cut. The voice model (63 MB, pinned revision, checked by SHA-256) downloads itself once into `tests/docs/movie/voice/` (git-ignored; never commit it). Without Piper, or with `MOVIE_VOICE=0`, the movie is made silent with the captions only.

Voice: Piper voice “alba” (en_GB), trained on a dataset from the University of Edinburgh's Centre for Speech Technology Research, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

It needs `ffmpeg` and writes 1280×720 at 30 fps. The GIF (800 px, 12 fps, keep it under 3 MB) is committed; the MP4 (about 45 s) isn't: it goes to `tests/docs/movie/out/HubSpot-Supertext-Translation.mp4` (git-ignored) or to `MOVIE_OUT`. Record it again when the Translate page changes. The kit is the same in every Supertext plugin repo: don't restyle it here.

### Install movie

`tests/docs/movie-install.ts` (`npm run docs:movie:install`) records the install and configuration movie with the same kit, voice and stand-ins (MP4 only, no GIF). A hosted app has no install commands, so there is no terminal scene: it shows the connect page and *Connect HubSpot* (HubSpot's sign-in and consent screen isn't shown, the stand-in approves at once; one spoken line sums it up), then *Settings*: the API key field with the fake key `st-demo-0000-0000-0000` and where to get a key, *Languages* (content in English, German ticked, its *Supertext code* searched and set to *German (Germany) (de-DE)*, *Translation review* left off), *Save*, *Test connection*, and the *Translate* tab where editors start. The MP4 (about 80 s) goes to `tests/docs/movie/out/HubSpot-Supertext-Translation-install.mp4` (git-ignored) or to `MOVIE_OUT`; it isn't committed. Record it again when the connect page or the settings change.

## End-to-end tests

`.github/workflows/e2e.yml` checks the app against the **real Supertext API**. There is no HubSpot account in CI (a real one would need the registered app and a user who signs in), so HubSpot is the stand-in (`tests/standin/hubspot.ts` with the sample account of `seed.ts`), and the checks read what the stand-in HubSpot received.

What runs:

1. `tests/e2e/features.mjs` asks the real API's `GET features` (no cost, no app or SDK code) whether it offers every pair the test translates: `en` → `de-CH`, `fr-CH`, `it-CH` (`E2E_SOURCE`, `E2E_TARGETS`).
2. `tests/e2e/live.ts` runs twice: with the Classic API (`E2E_API=v1`, `SUPERTEXT_API_KEY`, the checkbox left ticked as in a new installation) and with the platform API (`E2E_API=v2`, `SUPERTEXT_API_KEY_V2`, the test unticks it; skipped with a warning without that secret). The platform API run fails the link checks of the sample article for now (see *Supertext API protocol*), so that step has `continue-on-error` and its failures show as a warning, not a failed run. It starts the app and the stand-in HubSpot in its own process (in-memory store, the key from the GitHub secret, version reports off, `SUPERTEXT_REPORT_URL` on a stand-in) and uses the app's pages like an editor with Playwright: *Connect HubSpot* (the stand-in approves at once), Settings → English, `de-ch`, `fr-ch`, `it-ch` (each must preselect `de-CH`, `fr-CH`, `it-CH`), *Test connection* (the real key check; the key is never typed into the page), then on the Translate page the sample website page, landing page, blog post (German and French only: the sample blog has no Italian variant), marketing email and knowledge base article. It then checks in the stand-in HubSpot:
   - exactly one language version per item and language, a draft (nothing published or sent), the originals untouched;
   - every text the app translates (the app's own extraction, `extractItem`, decides which fields count) filled, and at least 80 % of them changed (unchanged ones are printed as `note`);
   - HubL, links, bold, italics and list items kept; no protocol leftovers (`data-st-id`, `data-hs=`, `data-st-ph`, `st-ph-`);
   - the text is in the target language (common-word count), `de-CH` without "ß";
   - the job summary (*Done: 3 created …*) and no error in the job panel;
   - translating both website pages again **as one batch** with *Update existing versions* updates the same drafts in place (*6 updated*, no new items, the job named *About us and 1 more*, both pages ticked again after the reload), checked again.
   - a batch of the three knowledge base articles into `de-CH` while the stand-in answers 503 for the middle one (`failItem`, more often than the app retries): the job finishes with *2 updated … 1 failed*, the failed result names HubSpot, and the articles before and after it are translated into German with the real API.
3. The docs screenshots (`npm run docs:screenshots`) against the stand-in HubSpot and, with the same secret, the real Supertext API (without it the Supertext stand-in), as described under *Screenshots*. If the images differ from `docs/images/` and the screenshot step succeeded, they are uploaded, and on `main` a second job commits them straight to `main` ("Docs: regenerate screenshots"). There is no pull request to review, and the push, made with the workflow's own token, starts no other workflow.

Triggers: weekly (Mondays 06:09 UTC), pushes to `main` that change the app, its tests or the workflow, pull requests that change `tests/e2e/` or the workflow, and by hand (*Actions → E2E → Run workflow*).

The secrets `SUPERTEXT_API_KEY` and `SUPERTEXT_API_KEY_V2` (organization or repository secrets, set by Remy) are the only place the keys live; sessions never use a live key. Without it, the real-API steps are skipped with a warning and only the screenshots run. Every run translates 8 items into 2–3 languages plus a batch update of 2 pages into 3 languages with that key.

Not covered without a real HubSpot account: HubSpot's real OAuth and how its content APIs store language variants; check those with `npm run hubspot:probe` and on the demo account (see *Demo*).

Locally (your own key, never a shared one):

```bash
SUPERTEXT_API_KEY=<your key> E2E_SOURCE=en E2E_TARGETS=de-CH,fr-CH,it-CH node tests/e2e/features.mjs
SUPERTEXT_API_KEY=<your key> npx tsx tests/e2e/live.ts                        # Classic API
E2E_API=v2 SUPERTEXT_API_KEY_V2=<your workspace key> npx tsx tests/e2e/live.ts  # platform API
E2E_STANDIN=1 npx tsx tests/e2e/live.ts     # without a key: the stand-in Supertext API translates (E2E_API=v2 for the platform API)
```

The output has one `ok`/`FAIL`/`note` line per check; any `FAIL` makes it exit with 1. When a run fails, the artifact **e2e-debug** holds screenshots of the app after every translation (7 days). HTTP 429 (`RATE_LIMIT_EXCEEDED`) usually means other repos' runs used the shared key at the same time: re-run the failed job.

## CI

`.github/workflows/ci.yml`: typecheck, tests, build, then `scripts/smoke.sh`: the built app against the stand-ins (OAuth with a cookie jar, settings, a website page translated into two languages with the Classic API and a marketing email with the platform API, the drafts checked in the stand-in, an API call without a session refused).

## Code quality and security checks

- **OpenSSF Best Practices badge** ([project 17901](https://www.bestpractices.dev/projects/17901), badge in the README): a self-assessment on bestpractices.dev, edited by Remy's GitHub account. It points to `CONTRIBUTING.md`, `SECURITY.md`, the tests, CI and these checks; when one of them changes, update the answers there too.
- **Base images** in the Dockerfiles are pinned by digest (`image:tag@sha256:…`, OpenSSF Scorecard: *Pinned-Dependencies*), so a build always gets the image that was tested; Dependabot's `docker` entry updates the digests and patch tags weekly (major and minor lines are ignored: a new Node or PHP line, e.g. PHP 8.6, is a decision, because the CMS has to support it first). To change a base image by hand, take the new tag's digest from the registry.
- **Scorecard** workflow (`.github/workflows/scorecard.yml`; weekly, on every push to `main` and when branch protection changes): [OpenSSF Scorecard](https://scorecard.dev) scores the repo's security practices (pinned actions, token permissions, branch protection, dependency updates, static analysis); findings appear under *Security → Code scanning*, results are published to the public Scorecard API.
- *Checks* workflow (`.github/workflows/checks.yml`): actionlint and zizmor lint the workflows on every push and PR; dependency review fails a PR that adds a package with a known vulnerability (moderate or worse).
- *Links* workflow (`.github/workflows/links.yml`): lychee checks all Markdown links weekly and when docs change; broken links open or update the issue "Broken links in the docs". Links that can't work from CI (the local app and stand-ins, API and OAuth endpoints, HubSpot's app behind a login) are listed in `.lycheeignore`.
- *Security scan* workflow (`.github/workflows/security-scan.yml`; on code changes, PRs, weekly on Monday and by hand): **Semgrep** (`p/default`, `p/typescript`, `p/nodejsscan`, `p/secrets`, `p/owasp-top-ten`, `p/github-actions`, `p/dockerfile`) fails on any finding; accepted ones carry a `// nosemgrep: <rule> -- <reason>` comment on the line before. **OWASP ZAP** (`scripts/zap.sh`, image pinned by digest): starts the built app with the stand-ins, logs in through the stand-in's OAuth, saves settings and runs the baseline scan (spider without form posts, so *Log out* and *Disconnect* aren't triggered, plus passive checks) with the session cookie on every request. Alerts the app accepts are in `.zap/rules.tsv` with their reason (the CSP's `img-src https:` for the Images tab, informational ones); any other warning fails the run. In CI, ZAP updates its rules at start, so it can find more than a local run without internet access. The report is the run's artifact `zap-report`. Locally: `npm run build && bash scripts/zap.sh` (Docker), and `bash scripts/zap.sh full` adds ZAP's active scan (attacks; only against the local app).
- *Strix pentest* workflow (`.github/workflows/strix.yml`, by hand only; a pilot): [Strix](https://github.com/usestrix/strix) AI agents (pinned version and sandbox image) attack the built app with the stand-ins, logged in, and read a clean copy of the source (`scripts/strix.sh`). The agents run in Docker and reach the app as `host.docker.internal:8080`; the stand-ins listen on 127.0.0.1 only, so they are out of reach. Inputs: scan mode (quick/standard/deep), an LLM budget in USD (default 20) and the model (default `anthropic/claude-sonnet-5-5`, organisation secret `ANTHROPIC_API_KEY`). The repo is public, so the log and the summary show only the number of findings; the results (`strix_runs/`, with working exploits) are the artifact `strix-results`, encrypted with the repository secret `STRIX_REPORT_PASSPHRASE` (`gpg --decrypt strix-results.tar.gz.gpg | tar -xz`). Never run it against Railway or a real HubSpot account. Locally: `npm run build && STRIX_LLM=… LLM_API_KEY=… bash scripts/strix.sh` (Docker, `pipx install strix-agent==1.8.0`).
- All workflows default to `permissions: contents: read` (the release job alone gets `contents: write`), check out with `persist-credentials: false`, and pin every action to a commit SHA with the version as a comment; Dependabot keeps the pins current.
- GitHub settings (set by Remy's setup script, not in the repo): secret scanning with push protection and CodeQL default setup.
- Before starting work in this repo, look at its open findings: code scanning alerts, secret scanning alerts, Dependabot PRs and the "Broken links in the docs" issue.
- `.github/workflows/support-triage.yml`: support requests from the Supertext integrations website arrive as issues labelled `support` (contact details stay in the Supertext CMS). Claude classifies each one: answers questions (marked `<!-- supertext:reply -->`, emailed to the sender by the CMS) and closes them, fixes bugs as pull requests for review (never merged automatically), labels feature requests `feature-request`. Only people with triage rights can add labels, so outsiders can't start it. Needs the organisation secret `ANTHROPIC_API_KEY`; the workflow is the same in every Supertext repo.

## Hosting (Railway)

The service **HubSpot** in the Railway project *supertext-cms-demos* (region `europe-west4-drams3a`, Amsterdam; https://hubspot-production-ac4d.up.railway.app) builds this repo's `Dockerfile` (context = repo root; set on the service, Railway ignores `railway.json`). Health check `/health`. Every push to `main` deploys. One instance only: jobs run in the web process.

| Variable | Value |
| --- | --- |
| `APP_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}`; `APP_URL/oauth/callback` is in the app's `redirectUrls` |
| `PORT` | `8080` (the domain routes to it) |
| `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET` | from the app's *Auth* tab in HubSpot |
| `SESSION_SECRET` | random secret for session cookies (without it: derived from the client secret, the app warns at start; changing it logs everyone out) |
| `DATABASE_URL` | the shared Postgres service with database `hubspot_supertext` (created on first start): `postgresql://${{Postgres.PGUSER}}:${{Postgres.PGPASSWORD}}@${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/hubspot_supertext` |
| `APP_ENCRYPTION_KEY` | random secret for stored tokens and keys; without it they are encrypted with a key derived from the client secret (the app warns at start) |
| `APP_ENCRYPTION_KEY_PREVIOUS` | earlier keys, comma-separated, that still decrypt (after changing `APP_ENCRYPTION_KEY`, or the client secret without it) |
| `SUPERTEXT_API_KEY_V2` | optional platform API key (`st_live_…`) on the server, for one account only (used when its *Classic API* is unticked) |
| `SUPERTEXT_API_KEY` | optional Classic API key on the server, for the same account (used while its *Classic API* is ticked) |
| `SUPERTEXT_API_KEY_ACCOUNT` | the HubSpot account ID (hub ID) that may use the server's keys; empty: no account |
| `SUPERTEXT_API_V2_ENDPOINT`, `SUPERTEXT_API_ENDPOINT` | optional; stand-ins only (default: the live platform API and the live Classic API); used for accounts whose *Environment* is Live, never for Staging or Testing |
| `HUBSPOT_SCOPES`, `HUBSPOT_OPTIONAL_SCOPES` | optional; default `oauth content` and the knowledge base scopes |
| `SUPERTEXT_REVIEW_URL` | optional; the review service for languages with *Translation review* on (default: Supertext's review service, `https://localizationreview-production.up.railway.app/v1/`; empty turns review off for every account) |
| `SUPERTEXT_VERSION_REPORTS` | optional; `0` turns the version reports off for every account |
| `SUPERTEXT_REPORT_URL` | optional; tests and stand-ins only (default: the live Commando Center) |

Never commit these values.

**Changing `APP_ENCRYPTION_KEY`:** put the old key into `APP_ENCRYPTION_KEY_PREVIOUS` in the same change, then restart; the start re-encrypts everything with the new key. If the log says *a stored secret could not be decrypted … set APP_ENCRYPTION_KEY_PREVIOUS* or *the stored tokens of HubSpot account … could not be decrypted; they are kept untouched*, the old key is missing: add it to `APP_ENCRYPTION_KEY_PREVIOUS` and restart. Until then those accounts look disconnected and without a Supertext key, but nothing of theirs is erased or deleted. If the old key is lost for good, the accounts have to connect HubSpot again and enter their Supertext key again (that replaces the stored values); accounts that never do are deleted 90 days after the daily check first found their tokens unreadable.

## Registering the app in HubSpot

Once, in Supertext's HubSpot developer account; everything works from a phone's browser:

1. HubSpot → Development → Keys → *Personal access key*: create one for the developer account (scope *Developer projects*).
2. GitHub → this repository → Settings → Secrets and variables → Actions: the secret `HUBSPOT_PERSONAL_ACCESS_KEY` and, under *Variables*, `HUBSPOT_ACCOUNT_ID` (the developer account's ID).
3. Actions → *Upload HubSpot app* → *Run workflow*. It runs `hs project upload` on `hubspot-project/` through HubSpot's own action (pinned); later it runs by itself whenever `hubspot-project/` changes on `main`. Without the variable it is skipped.
4. HubSpot → Development → Projects → *supertext-translation* → the app → *Auth*: copy the client ID and secret into the Railway variables `HUBSPOT_CLIENT_ID` and `HUBSPOT_CLIENT_SECRET` (the service redeploys).
5. Once per developer account: the app → **Distribution** tab → **Begin publishing** → *Agree to HubSpot's Acceptable Use Policy* (done 17 October 2026). Without it HubSpot refuses installs in real accounts (*Couldn't complete the connection … has not signed the acceptable use policy*); developer test accounts work either way. Leave the panel's other steps (three installs, Marketplace listing) for later. Until the app is listed it can be installed in up to 25 real accounts (developer test accounts don't count).

With the HubSpot CLI on a computer it is the same as step 3: `npm install -g @hubspot/cli`, `hs account auth`, `cd hubspot-project && hs project upload`. The install URL is the app's `/oauth/start`. An App Marketplace listing (review by HubSpot) comes later.

## Demo

The demo is a HubSpot account, not a container: HubSpot hosts the content, Railway only the app. Set it up by hand (HubSpot accounts can't be created from outside):

1. A HubSpot developer test account (or a CMS/Content Hub trial) *Supertext Demo*, with English as the primary language and German, French and Italian (Switzerland) as further languages, a blog with language variants and, if available, a knowledge base.
2. Content in English with the texts of `tests/standin/seed.ts`: an *About us* page, an *Advent calendar* landing page, the roasting blog post, the autumn newsletter and the order tracking article.
3. **Accounts** (the demo accounts rule, as far as HubSpot allows): Supertext staff get access as HubSpot users with **Super Admin**; for tests and screenshots invite a user with marketing and content edit permissions (the closest to an editor role). HubSpot users are invited by hand and can't be created from Railway variables; passwords stay in Keeper, never in the repo or chat.
4. Install the app in the demo account, enter the API key under Settings or set `SUPERTEXT_API_KEY_V2` (and `SUPERTEXT_API_KEY` for the Classic API) and `SUPERTEXT_API_KEY_ACCOUNT` (the demo account's hub ID) on Railway, choose `de-ch`, `fr-ch` and `it-ch`.

## Dependency updates

Dependabot (`.github/dependabot.yml`) opens weekly pull requests: minor and patch updates grouped into one, GitHub Actions in another, each major update on its own. Merge one when CI is green and it doesn't change what the app supports.

Some major versions are ignored on purpose: TypeScript (7.x is the native compiler; stay on 5.x until the tooling here is moved to it) and `@types/node` (the types must match the oldest Node version the app supports, Node 22). Lift an ignore rule when the app moves to the new version.

## Releasing

`package.json` holds the version (the release workflow's `VERSION_FILES`); the settings page reads it at runtime.

1. Move the *Unreleased* entries in `CHANGELOG.md` under a new `## X.Y.Z — YYYY-MM-DD` heading, leaving *Unreleased* empty.
2. Set the same version in `package.json` and `package-lock.json` (`npm version X.Y.Z --no-git-tag-version`).
3. Push to `main`. `.github/workflows/release.yml` tags `vX.Y.Z` and creates the GitHub release with the changelog section; 0.x versions are pre-releases. Railway deploys the code on the same push.

Never tag or create releases by hand.

## Known limitations / roadmap

- **Knowledge base confirmed on a real HubSpot account (26 November 2026, Service Hub Professional):** an article translated into German and Italian (Switzerland) as linked draft translations, once the knowledge base has those languages as multi-language variations; the editor link is `/knowledge-article/<account>/editor/<article>/content`.
- **Confirmed on a real HubSpot account (17 October 2026, account 149573099, EU data centre):** installing through OAuth (`/oauth/2026-09/token`, token introspection, the optional knowledge base scopes), token refresh, listing blog posts, a blog post into a language its blog has (`create-language-variation`, then `PATCH …/draft`: the French variant appears in HubSpot with the translated text), updating that draft again, and HubSpot's refusal for a language the blog doesn't have (*Blog does not have a variation for language de-ch*, now `blogLanguageMissing`). The developer account must have signed the Acceptable Use Policy first (see *Registering the app in HubSpot*).
- **All five kinds confirmed on a real HubSpot account (26 November 2026, account 149573099, EU data centre, Content Hub and Service Hub Professional trial):** two website pages and two landing pages (Elevate theme, drag-and-drop rich text) became language variants with translated name, page title, meta description and text; two blog posts went into the blog's `de-ch` and `it-ch` variants; two marketing emails (drag-and-drop *Plain email*) became copies with translated subject line, preview text and body; updating existing drafts again (*Update existing versions*) works for pages and emails; `{{ contact.firstname }}` survives, with its spaces since the placeholder change; editor links work on `app-eu1.hubspot.com`. The test content was made through HubSpot's API: a page made that way needs a template that exists in the account (`@hubspot/elevate/templates/blank.hubl.html`), else the editor says *This page's template is missing*.
- **Still open on a real account:**
  - modules other than rich text in real themes (the walker's `TEXT_KEY` list: headings, buttons, image alt texts of Elevate's own modules);
  - updating an existing knowledge base translation (`PATCH …/draft` on an article);
  - the knowledge base beta (26 November 2026, on a real account: the app sees articles once the account has Service Hub Professional and the app is connected again; `POST /articles` without `knowledgeBaseId` is refused with *Some required fields were not set: [knowledgeBaseId]*, now sent; a language the knowledge base has no multi-language variation for is refused with *'de-ch' is invalid or not supported by this knowledge base*, now `kbLanguageMissing`; the original's `tagIds` are refused for another language (*The following tag ids were not found in the knowledge base*, HTTP 404), so translations get no tags; so the article is created first with the original's title and then translated into its draft, like pages) may still change while it is in beta.
- Text in templates, global content (headers, footers), forms, CTAs and HubDB isn't translated; HubSpot keeps those per language elsewhere.
- A version removed after a failed translation is archived by HubSpot (`DELETE` archives pages, posts and emails); check whether an archived variant still blocks a new one in the same language.
- Translation files: one item per export; no bulk export yet.
- Expert review: quotes are kept in memory (one instance); a restart within the hour asks for a new price. Not tested against the live fused service yet.
- Batches take up to 50 items of one kind, ticked on one page of the list (selections don't carry over to other pages). The list loads at most 5,000 items per kind; searching uses HubSpot's names and slugs as loaded (kept a minute).
- Translation review: reviewers' corrections reach HubSpot only with the next translation (no push); the review service works only with live Supertext keys, and only with the Classic API until it speaks API v2 (then `forReview()` needs a v2 review URL).
- Jobs run inside the web process (one Railway instance); a restart marks a running job *interrupted*. A queue comes later.
- No HubSpot App Marketplace listing yet; no app card or app home page inside HubSpot (the developer platform's UI extensions could add a *Translate with Supertext* card later).
