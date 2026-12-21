# Changelog

All notable changes to Supertext Translation for HubSpot.

## Unreleased

- Changed: version reports and the ping answer name the plugin by its slug, `hubspot-supertext-translation`: the GitHub repository name in lower case, the identifier Supertext uses for it everywhere (admin plane, platform-api, Plugin Health). It sent `HubSpot-Supertext-Translation` before; Plugin Health maps the old name, so the installation keeps its history. Requests to the Supertext API keep their User-Agent.
- New: open expert reviews and the ones written into HubSpot appear under *Recent translations* on the Translate page, next to the AI translations, with their status and expected delivery.
- New: Expert review checks per language pair whether Supertext offers it yet (`GET /features`), as soon as languages are chosen, before any item is. Languages without it are named ("Expert review is not available yet for: Dutch.") and left out of the price; when none of the chosen languages has it, the section says "Expert review is not available yet for this language combination." and hides *Optimise your review* and the briefing. A refusal from Supertext when the price is asked ("Optimisation is not available for en → nl") is handled the same way instead of being shown as an error.
- Changed: the translate button is off while no language is ticked.
- Fixed: Expert review's notes on items left out of the price name the language ("About us → German (Switzerland): An expert review into this language is already on its way."), and the languages without expert review are named together in one line ("Expert review is not available yet for: Dutch, Spanish.").
- Fixed: the "Select an item and at least one language." note under the translate button goes away once the selection changes.
- Fixed: Expert review showed an empty green button while no price was there yet.
- Changed: the Expert review section is set off from the translate button like the other sections, titled *3. Expert review*, with a one-line introduction.
- Changed: *Export for translation* and *Import translation* are shown only while no Supertext API key is configured (the account's own or the server's, for either API); with a key, Supertext translates.
- Changed: the top bar shows the HubSpot user without the account's domain (it is in the tooltip).
- Changed: the translate button reads *Translate … with Supertext AI*.
- Changed: Expert review gets its price by itself whenever the items, the languages or *Optimise your review* change (the *Get price* button is gone); the briefing goes with the order and no longer asks for a new price. The briefing box is as wide as the section.
- Changed: *Remove the saved key* is now a link next to the API key field, with a tooltip saying what it is for, and asks before removing the key (it was a checkbox further down).
- Security: node-html-parser 9.0.22 (css-select 7, css-what 8.1.0), which fixes a moderate css-what advisory.
- New: *Environment* under Settings → Supertext API key: Live (default), Staging or Testing, with the API address in use shown next to it; it follows *Classic API*. Translation review works on Live only.
- Changed: the *Classic API* help now reads "Choose between the Classic Supertext API and the new Platform API (Recommended)."
- Fixed: Settings → *Supertext API key*: the account and key links switch between supertext.com and platform.supertext.com as soon as *Classic API* is ticked or unticked, not only after saving.
- With *Classic API* unticked, the links next to the API key, in the key check and in the "no API key" and "authentication failed" errors go to platform.supertext.com: [Settings → Integrations → API keys](https://platform.supertext.com/en/settings/integrations) for the workspace key and [platform.supertext.com/en/signup](https://platform.supertext.com/en/signup) for a new account (English, German, French, Italian). With the Classic API they still go to supertext.com.
- Changed: **Expert review**, as on Supertext's platform: the checkbox *Optimise your review* ("A more detailed review with stylistic fixes.") shows the briefing box "Brief your reviewer on your tone, audience or brand voice"; the price line and the History name the service *Expert review* or *Expert review, optimised*.
- Added: **Expert review** on the Translate page, with the platform API: a Supertext expert checks and corrects the AI translation, without a briefing *Verification*, with one *Optimisation*. *Get price* shows the price, words and expected delivery; *Order* places one order per language. Delivered reviews are written into HubSpot automatically through a signed Supertext webhook, or with *Update status* on the History tab, which lists every expert review. Supertext SDK 0.8.2.
- Changed: with *Classic API* unticked, Settings hides the Classic-only *Translation review* column (the ticks are kept) instead of explaining it doesn't apply.

## 1.6.1 — 2026-11-30

- Fixed: changing `APP_ENCRYPTION_KEY` without `APP_ENCRYPTION_KEY_PREVIOUS` erased every account's HubSpot tokens a minute after the start (and their data 30 days later), although the stored values were kept for the key to be configured. Tokens no key opens are now left alone, and the daily check says which variable brings them back. The account's Supertext API key is kept the same way: saving Settings without entering a key, or connecting HubSpot again, no longer overwrites a stored key that can't be decrypted. If the key never comes back, such accounts are deleted after 90 days instead of 30 (see the developer guide, *Hosting*).
- Fixed: over HTTPS the interface language was stuck at the one chosen before 1.6: the browser still has the cookie from before the rename and sends it first, so *Automatic* and every other choice had no effect. The language chosen before is kept, under the new name.
- Fixed: a batch stopped at the item HubSpot refused for a moment (a 404, 429 or 5xx): the items after it were never translated, although an item that fails isn't supposed to stop the others. Only an error that makes everything fail (no API key, HubSpot unreachable, the credit used up) still stops a batch.
- Fixed: a failed note of a translation's images deleted the language version it had just made, after it was translated and paid for. Such a failure is now only logged, like the one for links.
- Fixed: the Translate page kept showing *Not translated* for up to a minute after importing a translated file.
- Fixed: searching the Translate page by address found no knowledge base article (an article's address is its path).
- Fixed: translating the same item twice in one request was refused with *Select an item and at least one language* instead of translating it once.
- Changed: the *Images* list reads the titles of the versions it shows six at a time instead of one after the other, so the page is quicker and leaves a running translation its share of HubSpot's rate limit.
- Changed: `/.well-known/security.txt` may be cached for a day again (every page is still `no-cache, private`); lists of items are dropped from memory once they are a minute old; one HubSpot token manager for the app and the daily install check, so an account's token is never refreshed twice at once.

## 1.6.0 — 2026-11-30

- Added: **Supertext's platform API**, as an option. The new **Classic API** checkbox next to the API key is ticked by default, so nothing changes. Untick it to translate through Supertext's new platform API with a workspace key (`st_live_…`): texts go to Supertext directly instead of as a document. It doesn't keep links and lists as reliably as the classic API yet, so check its translations before publishing. *Test connection* checks the key against the API the checkbox chooses, also before saving. Supertext SDK 0.8.0. New messages: *Your Supertext credit is used up* and *Supertext refused the request*. *Translation review* works with the Classic API only for now; with the platform API those languages are translated directly. Server keys: `SUPERTEXT_API_KEY_V2` next to `SUPERTEXT_API_KEY`.
- Security: over HTTPS the cookies are named `__Host-st_session`, `__Host-st_locale` and `__Secure-st_oauth_state`, so the browser enforces Secure, the path and no other domain (OWASP ASVS); after the update everyone signs in once more and the interface language is chosen again. Log out and Disconnect clear what the browser cached and stored for the app (`Clear-Site-Data`).
- Security: `/.well-known/security.txt` says where to report a vulnerability (RFC 9116).
- Security: what the Content-Security-Policy blocks in a browser is reported to Supertext Plugin Health (*CSP reports*), so a page broken by the policy shows up the same day.
- Security: every cookie (session, OAuth state, interface language) is set and deleted with `HttpOnly` and `SameSite=Lax`; stored secrets only accept full-length authentication tags; pages send a `Permissions-Policy` that turns off camera, microphone, location, payment and USB. Found by the new security scans (Semgrep and OWASP ZAP, weekly and on every code change).

## 1.5.0 — 2026-11-28

- Security: stored tokens and API keys name the key they were encrypted with, earlier keys still decrypt (`APP_ENCRYPTION_KEY_PREVIOUS`, and the client secret), and values are re-encrypted with the current key on start, so changing `APP_ENCRYPTION_KEY` or the client secret no longer loses them silently; a value no key opens is logged. Request bodies are limited to 1 MB (the import: 10 MB), *Test connection* to 10 and new translations to 30 a minute per account, with at most 5 running at once (*Too many requests*). HSTS over HTTPS; the container no longer runs as root.

- Added: **each person has their own session.** The app shows who is logged in (their HubSpot login, top right) and records who started each translation (*History*: *Started by …*). **Log out** ends this browser's session.
- Changed: sessions last **7 days** (before: 30), then you log in with HubSpot again, which only works while you still have access to the HubSpot account. *Disconnect HubSpot* ends every session, also if the account connects again. Everyone has to log in once after this update.

- Changed: **Disconnect HubSpot** also removes the app from the HubSpot account (Connected apps); HubSpot emails the account's admins.
- Added: an uninstall in HubSpot is noticed within a day, and the account's settings, API key and history are deleted 30 days later (connecting again before keeps everything).

- Security: every page sends a strict Content-Security-Policy (only the app's own scripts, styles and fonts; no inline scripts; never inside a frame), and *Links/Images → Images* shows only `https:` image addresses as thumbnails (anything else as text).

- Security: the Supertext API key on the server (`SUPERTEXT_API_KEY`) is only used for the one HubSpot account named in the new variable `SUPERTEXT_API_KEY_ACCOUNT` (the demo account). Every other account needs its own key, so nobody who installs the app can translate on the server's key.

## 1.4.1 — 2026-11-27

- Fixed: *Publish translations right away* left new page and blog post versions as drafts on a real HubSpot account: pushing the draft live only updates pages that are already published. A version that was never published is now scheduled to go live a few seconds later. HubSpot's own rules show as the reason when it refuses (a blog post needs an author and a featured image).
## 1.4.0 — 2026-11-27

Batches, long lists, publishing right away and localized screenshots that stay.

- Added: translate up to **50 items at once**: tick several pages, posts, emails or articles (or all on the page) and click *Translate 2 items into 3 languages with Supertext*. The items run one after the other; the result shows a row per item and a column per language, and an item that fails doesn't stop the others. Links between items of the same batch point to each other's new versions.
- Added: long lists on the Translate page: all items are loaded (not only the latest 25), 50 per page with *Previous page* / *Next page*, **search by name or URL**, and the filters *Languages missing* and *All languages done*. The list is kept for a minute (*Reload the list* loads it again at once) and reloaded after each translation.
- Added: *Settings → Translation → Publish translations right away* (off by default): website pages, landing pages, blog posts and knowledge base articles are published as soon as they are translated, and updating a version publishes its new text. Marketing emails are never sent; they stay drafts. Publishing knowledge base articles needs a new optional HubSpot permission: accounts connected before need to connect HubSpot again. If HubSpot refuses to publish, the version stays a draft and the result says why.
- Added: updating a translation keeps its **localized screenshots**: an image the translation has of its own stays as long as the original's image in that place doesn't change. When the original's image is replaced, the translation gets the new one and the result says *1 image to check*. The **Links** tab is now **Links/Images**, with an *Images* list: every image in the translations, original beside translation, *To check* / *Own image* / *Same as the original*, and *Mark as checked*.
- Added: a **History** tab with every translation, 50 per page, filtered by kind of content and *With failures* / *Running*; each opens its full result. *Recent translations* links to it, and the Translate page's result box shows the latest translation of the open tab (not of another kind).
- Added: *Settings → HubSpot → Connect HubSpot again*: grants new permissions (such as publishing knowledge base articles) and keeps the API key, settings and history.
- Added: *Update links now* explains what it does in a tooltip.
- Changed: the Translate page marks each language with an icon instead of text: a green check opens the version in HubSpot, a dashed circle means not translated; the language's name and the state are in the tooltip, with a legend under the list.
- Changed: the language columns on the Translate page and in batch results are headed by the short language code (`DE-CH`), with the language's name as a tooltip, so many languages fit.
- Changed: after a translation the page reloads with that job and its items ticked; opening the Translate page later starts with nothing ticked.
- Changed: *Point links to the translated pages, posts and articles* is marked **Beta** (in the settings and on the Links page) and is off by default for new accounts; accounts that already saved the setting keep their choice.
- Changed: the list of links between translations has its own **Links** tab in the top bar (before, it was only linked from the settings).

## 1.3.0 — 2026-11-27

Links that follow the language, and translated addresses.

- Added: links between translations point to the same language: from and to website pages, landing pages, blog posts and knowledge base articles, and from marketing emails (in text and in HubSpot's link fields such as buttons). Items can be translated in any order: a link to an item without a translation yet waits and is updated when the app translates that item. *Settings → Translation → See the list* shows all links, filtered by *Waiting*, *Translated* or *Kept on the original* (*Keep the original link*, *Update links now*). On by default; *Point links to the translated pages, posts and articles*.
- Added: new language versions get their address (URL) in their language: `/de-ch/about-us` becomes `/de-ch/ueber-uns`, for pages, blog posts and knowledge base articles. On by default; *Settings → Translation → Translate the addresses (URLs) of new versions*. Existing versions keep their address.

## 1.2.0 — 2026-11-26

- Added: Indonesian, Romanian, Thai and Vietnamese (`id`, `ro`, `th`, `vi`) can be chosen as Supertext languages, all with formal and informal address (Supertext SDK 0.7.0).

## 1.1.0 — 2026-11-26

Knowledge base articles, website and landing pages, blog posts and marketing emails tested on a real HubSpot account (26 November 2026).

- Added: *Send configuration to Supertext* on the settings page: sends the account's language mapping to Supertext support in one report (Supertext Plugin Health 0.4.0). Nothing is sent while version reports are off.
- Changed: a knowledge base translation is created before anything is sent to Supertext, so a language the knowledge base doesn't have costs no translation; it fails with *The knowledge base has no “it-ch” version in HubSpot yet* and says where to add it.
- Changed: version reports go to `https://pluginhealth.supertext.com` (Supertext Plugin Health 0.4.0).
- Changed: the docs screenshots show real Supertext translations: CI takes them with the live API (secret `SUPERTEXT_API_KEY`); the Supertext stand-in translates only without the key. Version reports still go to the stand-in.
- Changed: language lists name Supertext's languages the way Supertext's own language list does, in the interface language: *German (Switzerland)*, *Deutsch (Schweiz)*, *allemand (Suisse)*, *tedesco (Svizzera)* instead of *Swiss High German*, *Schweizer Hochdeutsch*, *allemand suisse*, *alto tedesco svizzero* (likewise *French (Switzerland)*, *English (United States)* …).
- Fixed: translations glued personalization tokens to the word before them (*Hallo{{ contact.firstname }}*) and, in emails, moved the comma after the token into the next paragraph. The token now travels to Supertext with its own text, so the AI reads a normal sentence, and a space the original had next to a token is put back.
- Fixed: *Open in HubSpot* for a knowledge base article opened a page that doesn't exist; it now opens the article editor (`/knowledge-article/<account>/editor/<article>/content`).
- Fixed: knowledge base translations failed with *The following tag ids were not found in the knowledge base*: HubSpot's tags belong to one language, so translations are now created without the original's tags (add tags in that language in HubSpot).
- Fixed: knowledge base articles failed with *HubSpot answered with HTTP 400 … Some required fields were not set: [knowledgeBaseId]*. A translation is now created in its original's knowledge base (found on a real HubSpot account).

## 1.0.0 — 2026-11-10

First stable release. Every plugin release is now tested end to end against the live Supertext API (`.github/workflows/e2e.yml`).

- Support: the Supertext support form is linked in the README, the user guide and GitHub's "New issue" page.
- Docs: demo movie in the README (`docs/images/demo.gif`, recorded against the stand-ins with `npm run docs:movie`; the MP4 version, not committed, is narrated with the Piper voice “alba”) and an install and configuration movie (`npm run docs:movie:install`: connecting HubSpot, the API key, the language mapping, *Test connection*; narrated MP4, not committed).
First version, tested on a real HubSpot account (17 October 2026: installing with OAuth, token refresh, blog posts into language variants and updating their drafts) and against a stand-in of the HubSpot APIs; pages, emails and the knowledge base still to be tried on a real account.

- Hosted app installed in HubSpot with OAuth (`content` scope; the knowledge base scopes when the account has them). The HubSpot app definition is in `hubspot-project/` (developer platform 2026.09).
- Translates website pages, landing pages, blog posts, marketing emails and knowledge base articles with Supertext AI on the app's *Translate* page. Pages and posts become HubSpot language variants in the original's multi-language group, emails get one copy per language, articles a linked translation; everything as a draft, nothing published or sent.
- Translates titles, meta descriptions, subject line, preview text, plain-text version, rich text and the text fields of modules and drag-and-drop sections; keeps layout, images, links, forms and HubL / personalization tokens (refuses a translation that lost one).
- *Update existing versions* is ticked by default (with a warning that changes made by hand are replaced); unticked, existing language versions are kept. A sent email copy is never changed.
- Settings per HubSpot account: Supertext API key (stored encrypted, with account and API key links) with the automatic key check and *Test connection*, the content language, target languages with their Supertext codes chosen from a searchable dropdown of Supertext's languages (type part of a name or code), the same language's variants first, preselected with the exact code or the usual variant (German → `de-DE`, English → `en-US`, Chinese (China) → `zh-Hans`, Spanish (Mexico) → `es`), which also applies to a language nobody mapped; languages without one (`fr-be`, `en-au`, `no` …) show *— choose —* and aren't translated until chosen, form of address, *Send version information to Supertext* (Commando Center through Supertext Plugin Health 0.1.0; Supertext SDK 0.4.0), disconnecting, and the app version linked to its release.
- **Translation review** per language (Settings → Languages, a checkbox next to the language's Supertext code, off by default): translations into a ticked language go through Supertext's review service (Supertext Localization Review), where customers and Supertext linguists correct them on the website with a Chrome extension; corrections come back into HubSpot with the next translation, and texts translated before keep their (reviewed) wording. Same API key, billing, languages and messages; other languages keep going directly to Supertext. New server variable `SUPERTEXT_REVIEW_URL` (defaults to Supertext's review service; empty turns review off for every account and hides the column). All four interface languages.
- Requests to Supertext (and the review service) name the app's version in the User-Agent (`HubSpot-Supertext-Translation/<version>`).
- Recent translations with the result per language and links into HubSpot's editors.
- Export for translation (XLIFF 1.2 or HTML) and import of translated files; Supertext SDK 0.5.0. On the Translate page, *Export for translation* downloads the chosen item's texts for the ticked languages as an XLIFF file (for translation tools; personalization tokens as protected tags) or an HTML file (one language, e.g. for Supertext's web app); the new *Import translation* page reads the translated file back and writes the language versions as drafts like a Supertext translation, with a summary of imported, skipped (source changed since the export; optional), untranslated, invalid and missing texts. No API key needed; uploads up to 10 MB, never stored.
- Supertext's look: the Supertext logo in a deep-green header, Supertext's colours, pill buttons and the Inter font (bundled), and the Supertext favicon.
- Interface in English, German, French and Italian, in the browser's language unless *Settings → Interface language* chooses another one for that browser (no language switch in the header), also on phones (the pages fit the screen; wide tables scroll inside their card; Save stays at the bottom of the settings). The stylesheet and script addresses change with every release, so browsers, Safari on iPhone included, load the new layout right away instead of a cached one.
- `npm run hubspot:probe` to look at a real account (read-only).
- A language version is made in HubSpot before its texts are translated, so a version HubSpot refuses (for example a blog without that language) costs no translation; *The blog has no “fr-ch” version in HubSpot yet* explains how to add it. A version made for a translation that then fails is removed again.
- Hosted on Railway at https://hubspot-production-ac4d.up.railway.app; the HubSpot app definition is uploaded by the *Upload HubSpot app* workflow.
