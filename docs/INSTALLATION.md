# Installation guide — Supertext Translation for HubSpot

For HubSpot super admins and administrators setting up Supertext Translation.

> **Status: tested on a real HubSpot account** (installing, and all five kinds of content: website and landing pages, blog posts, marketing emails and knowledge base articles). It isn't in the HubSpot App Marketplace yet. Ask Supertext before using it on a live website.

## How it works

Supertext Translation is an app that runs on Supertext's servers and connects to your HubSpot account. For each item you translate, it makes one **version per language** in HubSpot, saved as a **draft**, with the texts translated by Supertext AI:

| Content | What the app makes |
| --- | --- |
| Website pages, landing pages | A language variant of the page in HubSpot's multi-language group (the same as *Create a new language variation* in HubSpot), its draft written |
| Blog posts | A language variant of the post, in the blog's variant for that language |
| Marketing emails | A copy of the email per language (*Autumn newsletter · DE-CH*), with the language set |
| Knowledge base articles | A translation of the article, linked to it (Service Hub Professional or Enterprise) |

You review the drafts in HubSpot and publish or send them as usual. If you prefer, [*Publish translations right away*](#3-settings) publishes pages, posts and articles as soon as they are translated (off by default). The app never sends an email and never changes the original.

## Requirements

| | |
| --- | --- |
| HubSpot | A HubSpot account with Content Hub or Marketing Hub. Multi-language pages and blogs need Professional or Enterprise; the knowledge base needs Service Hub Professional or Enterprise. You install the app as a **super admin** (or a user with the *App Marketplace access* permission). |
| Languages in HubSpot | Pages, posts and emails carry a language in HubSpot (page settings → *Language*). For blog posts, the blog needs a language variant for each target language: HubSpot → Settings → Content → Blog → *Add blog language variation*. |
| Supertext | An account with an API key, see [step 1](#1-get-a-supertext-account-and-api-key) |

## 1. Get a Supertext account and API key

1. **Account:** no Supertext account yet? [Log in or create one](https://www.supertext.com/person/en/account/signin) with your email address.
2. **API key:** generate it at [supertext.com → Integrations → API](https://www.supertext.com/en/integrations/api). Only users with the **Admin** role in the Supertext account can do this; otherwise ask your Supertext account admin for a key.
3. **Platform API** (only if you untick *Classic API*): no account on Supertext's platform yet? [Create one at platform.supertext.com](https://platform.supertext.com/en/signup). Generate the workspace key (`st_live_…`) at [platform.supertext.com → Settings → Integrations → API keys](https://platform.supertext.com/en/settings/integrations).

The app's settings page links to these pages next to the API key field: to supertext.com while *Classic API* is ticked, to platform.supertext.com while it isn't.

**Which API:** **Classic API** next to the key is ticked by default: the app uses Supertext's classic API with a key from supertext.com → Integrations → API. Untick it to try Supertext's new **platform API** with a workspace key (it starts with `st_live_`; generate it at [platform.supertext.com → Settings → Integrations → API keys](https://platform.supertext.com/en/settings/integrations); see [Supertext's API documentation](https://www.supertext.com/en/neo/documentation/api)). The platform API doesn't keep links and lists as reliably yet (a link can end up on the wrong word, or a list's markup can break), so check its translations before publishing.

## 2. Install the app in HubSpot

Open the app (Supertext sends you its address until it is listed in the HubSpot App Marketplace) and click **Connect HubSpot**. The page is in your browser's language; the links at the bottom switch to English, German, French or Italian. HubSpot asks you to choose the account and to allow *Supertext Translation* to access your content; confirm. If your account has the knowledge base, HubSpot also offers access to it. You come back to the app's settings.

<img src="images/connect.png" alt="Supertext Translation for HubSpot: what the app does in three points, the button Connect HubSpot and the interface languages English, Deutsch, Français and Italiano" width="640">

The app asks HubSpot for:

| Scope | Why |
| --- | --- |
| `content` | Read website pages, landing pages, blog posts and marketing emails, and create their language versions as drafts |
| `cms.knowledge_base.articles.read`, `cms.knowledge_base.articles.write` (optional) | Read knowledge base articles and create their translations. Left out if the account doesn't have the knowledge base. |
| `cms.knowledge_base.articles.publish` (optional) | Publish article translations, only with *Publish translations right away* on. |

Everyone in your team who connects the same HubSpot account shares its settings. The connection stays until you disconnect it in the app or uninstall the app in HubSpot (Settings → Integrations → Connected apps).

### Who can use the app

- **Logging in is connecting.** Each person opens the app and clicks *Connect HubSpot*; HubSpot asks them to log in and only lets people through who may install apps in that HubSpot account (usually Super Admins). For an account that is already connected, this just logs them in: the settings stay.
- **Each person has their own session.** The app knows who logged in (their HubSpot login, shown at the top right) and records who started each translation (*History*). **Log out** at the top right ends only that browser's session.
- **Sessions last 7 days.** Then the person logs in with HubSpot again. Someone who was removed from the HubSpot account (a colleague who left) can no longer log in, so their access ends within 7 days at the latest.
- **Disconnect ends every session.** After *Disconnect HubSpot*, nobody stays logged in, also if the account connects again later.
- Everyone who is logged in has the same rights: translating, settings and *Disconnect*.

## 3. Settings

Enter the API key, choose your languages and click **Save**. Saving checks the API key automatically (free of charge, nothing is translated) and shows the result under the key: *API key checked: the connection to Supertext works.* means everything is in place. **Test connection** runs the same check again, also for a key you have typed but not saved yet.

<img src="images/settings.png" alt="Supertext settings: the saved API key, the Classic API checkbox ticked with its explanation, the environment Live with the address in use (https://api.supertext.com/v1/) next to it, links to create a Supertext account and generate the key, the API key check result and Test connection, both saying the connection to Supertext works; the language of the content (English); German with the Supertext language German (Germany) (de-DE) in its dropdown, Italian (Switzerland), French (Switzerland) and German (Switzerland) ticked with Italian (Switzerland) (it-CH), French (Switzerland) (fr-CH) and German (Switzerland) (de-CH) preselected; the Translation review column with only German (Switzerland) ticked; the form of address, Translate the addresses (URLs) of new versions (ticked), Publish translations right away (not ticked) and Point links to the translated pages, posts and articles (marked Beta, ticked); Send version information to Supertext with the Send configuration to Supertext button; the interface language (automatic); the connected account swiss-chocolate.example with the knowledge base connected and Connect HubSpot again; and the version 0.1.0" width="720">

<img src="images/settings-code-search.png" alt="The Supertext code of German being searched: ger typed in the field, the list shows Suggested: German (Austria) de-AT, German (Germany) de-DE (the current choice, in bold), German (Switzerland) de-CH, Swiss German (Bern) and Swiss German (Zürich)" width="640">

| Setting | Default | Purpose |
| --- | --- | --- |
| API key | – | Your Supertext key, with or without the `Bearer` or `Supertext-Auth-Key` prefix; stored encrypted. Once a key is saved, the link *Remove the saved key* next to the field deletes it after asking (its tooltip says when that's useful: a revoked or leaked key, or before someone else takes over the account). Until a new key is entered, nothing can be translated; settings and translations stay. |
| Environment | Live | Which Supertext installation the app talks to: **Live** (customers' default), **Staging** or **Testing** (Supertext's test installations; their keys come from their own Supertext sites). The address in use is shown next to it and follows *Classic API*: Live `https://api.supertext.com/v1/` or `https://api-platform.supertext.com/v1/`, Staging `https://api.staging.supertext.com/v1/` or `https://api-platform.staging.supertext.com/v1/`, Testing `https://api.testing.supertext.com/v1/` or `https://api-platform.testing.supertext.com/v1/`. *Test connection* checks the environment shown on the page. Translation review works on Live only: on Staging and Testing, ticked languages are translated directly. |
| Classic API | On | Choose between the Classic Supertext API and the new Platform API. On: Supertext's classic API (API v1), with a key from supertext.com → Integrations → API. Off: Supertext's new platform API, with a workspace key (`st_live_…`) from [platform.supertext.com → Settings → Integrations → API keys](https://platform.supertext.com/en/settings/integrations); it doesn't keep links and lists as reliably yet. The two use different keys: after changing it, enter the matching key and click **Test connection**. *Translation review* works with the Classic API only for now and is hidden while it is off. Off also offers [expert review](USER_GUIDE.md#expert-review) (a Supertext expert checks and corrects your translation, paid per order with the same key): the app registers a Supertext webhook at `<APP_URL>/webhooks/reviews/<HubSpot account ID>` when `APP_URL` is a public https address. |
| Test connection | – | Checks the key (entered or saved) with Supertext, without translating anything. The result of the saved key's check is shown under the key with its time (UTC). |
| Language of your content | English | Used for items that have no language set in HubSpot (HubSpot needs it to make a language variant). Items that have one are translated from their own language. *Let Supertext detect it* lets Supertext find the language, but pages without a language then can't get variants. |
| Translate into | none | The languages to translate into, as HubSpot codes (`de-ch`, `fr`, `en-gb` …): use the same languages as your website and blog variants in HubSpot. |
| Supertext code | the suggestion (see below) | The language mapping: the code Supertext uses for this HubSpot language, chosen from a searchable dropdown of Supertext's languages: click it and type part of a name or code (`germ`, `de-ch`, `chin`), then pick one with a click or Enter (name and code, e.g. *German (Switzerland) (de-CH)*; the variants of the same language first, e.g. for German `de-CH`, `de-DE`, `de-AT` and Swiss German for Zürich and Bern). German, English, French, Italian and Portuguese have a region (`de-CH`, `de-DE`, `de-AT`, `en-US`, `en-GB`, `fr-CH`, `fr-FR`, `it-CH`, `it-IT`, `pt-BR`, `pt-PT`), Chinese and Serbian a script (`zh-Hans`, `zh-Hant`, `sr-Latn`, `sr-Cyrl`), Norwegian is `nb`; the others are the bare language (`es`, `nl`, `sl` …). Until you save a code, each dropdown preselects a suggestion, and a language nobody saved is translated with it: the same code where HubSpot's code is a Supertext code as it is (`de-ch` → `de-CH`, `es`, `nl`), else the default in the table below. A language with neither shows *— choose —* in orange, isn't translated (*has no Supertext code yet*) and the page warns about it while it is ticked. Saving stores the code shown in every dropdown. A code Supertext doesn't offer isn't saved (*Saved, except these codes …*). The same mapping gives the source language (`en-us` is sent as the source `en`). |
| Translation review | off | A checkbox per language, next to its *Supertext code*: translations into a ticked language go through Supertext's review service, see [Translation review](#translation-review). Classic API only for now: hidden while *Classic API* is unticked (the ticks are kept). |
| Form of address | Let Supertext decide | *Formal* (German "Sie", French "vous") or *Informal* ("du", "tu"). Sent only for languages where Supertext offers it; the page names the ticked languages that don't have it, which are translated with Supertext's default. |
| Translate the addresses (URLs) of new versions | On | Under *Translation*. A new version gets an address in its language: `/de-ch/about-us` becomes `/de-ch/ueber-uns`, `/de-ch/blog/how-we-roast-our-cocoa-beans` becomes `/de-ch/blog/wie-wir-unsere-kakaobohnen-roesten` (pages, blog posts, knowledge base articles; emails have none). Versions that exist already keep theirs, so published links don't break. Languages in other scripts (Japanese, Russian …) keep the original address. Off: every version keeps the original's address with HubSpot's language prefix. |
| Publish translations right away | Off | Under *Translation*. Off (recommended): every version is a draft to review and publish in HubSpot. On: website pages, landing pages, blog posts and knowledge base articles are published as soon as they are translated (also imported translation files), and *Update existing versions* publishes the new text of an existing version too; with link updates on, a published translation whose links are fixed later is published again. Marketing emails are never sent: they stay drafts. Articles need the publish scope (see *Connect HubSpot*); without it they stay drafts and the result says *not published*. A page or post that was never published goes live a few seconds after the translation (HubSpot schedules it). HubSpot's own rules apply: a blog post needs an author and a featured image (or *featured image* turned off in the post's settings). If HubSpot refuses to publish, the version stays a draft and the result gives HubSpot's reason. |
| Point links to the translated pages, posts and articles (beta) | Off | Under *Translation*. See [Links between translations](#links-between-translations-beta). A beta for now. Off: links in translations keep pointing to the originals, and none are recorded. |
| Send version information to Supertext | On | See *Version information* below. |
| Interface language | Automatic | The language of the app's own pages: your browser's language, or English, Deutsch, Français or Italiano. Saved for this browser only, so each colleague can choose their own; it doesn't change which languages your content is translated into. |

Suggestions for HubSpot languages without an exact Supertext code (the Supertext SDK's defaults):

| HubSpot code | Suggested Supertext code |
| --- | --- |
| `de`, `en`, `fr`, `it`, `pt` | `de-DE`, `en-US`, `fr-FR`, `it-IT`, `pt-PT` |
| `zh-cn` / `zh-hk`, `zh-tw` | `zh-Hans` / `zh-Hant` |
| `sr` | `sr-Latn` |
| `es-mx`, `nl-be` (a region of a language Supertext offers without one) | `es`, `nl` |
| `en-au`, `en-ca`, `fr-be`, `fr-ca`, `no`, and languages Supertext doesn't offer (`ar`, `he`, `ro`, `uk`, `vi` …) | none: *— choose —* (choose one, e.g. `en-GB` for `en-au`, `fr-FR` for `fr-be`, `nb` for `no`) |

The settings page also shows whether the knowledge base is connected and the app's version, linked to its release notes.

## Links between translations (beta)

Pages, blog posts and knowledge base articles link to each other in all directions, and emails link to them too. With *Point links to the translated pages, posts and articles* turned on under *Settings → Translation* (a beta for now, so it is off until you turn it on), a link in a translation to another website page, landing page, blog post or knowledge base article of the account points to that item in the same language: `https://www.example.com/en/about-us` becomes `https://www.example.com/es/sobre-nosotros`, `/en-us/knowledge-base/troubleshooting-orders#missing-order` becomes `/es/knowledge-base/solucion-de-problemas-con-pedidos#missing-order`. Links in text and HubSpot's link fields (buttons, images, CTAs to a page, where the page's ID is updated too) are covered; full and relative addresses work; anchors and query strings are kept. Links to anything else (other sites, anchors on the same page) stay as they are.

Items can be translated in any order. A link to an item that has no version in that language yet stays on the original and **waits**: when the app translates that item, it updates the link in the drafts that wait for it. The **Links/Images** tab (*Links*) in the app's top bar lists all of them (*Settings → Translation* also says how many links there are and how many wait, and links to the list):

<img src="images/links.png" alt="Links between translations: filter tabs All (14), Waiting (9), Translated (5), Kept on the original (0); rows with the language, the translation and its kind (Über uns, Website page; Autumn newsletter · DE-CH, Marketing email; Eine Bestellung zurücksenden, Knowledge base article …), what it links to (Contact, Website page; How we roast our cocoa beans, Blog post …) and where it points (The translation, or The original, waiting, with a Keep the original link button); below, Update links now and its explanation" width="720">

- **Filter** by *Waiting*, *Translated* or *Kept on the original*. Each title opens the item in HubSpot's editor.
- **Keep the original link** leaves a waiting link on the original for good, also when that item is translated later. *Wait for the translation* undoes it.
- **Update links now** checks the translations with waiting links again, for example after items were translated by hand in HubSpot.

Only the drafts of translations the app made are changed, and only their links (an editor's other changes stay). A published translation then has a new draft to publish (with *Publish translations right away* on, the app publishes it).

## Translation review

With **Translation review**, people check the translations on the website itself and correct them there: customers or Supertext linguists open the original and the translated page side by side in Chrome with the *Supertext Localization Review* extension and fix texts in a side panel. Their corrections come back into HubSpot.

Turn it on per language that is translated **into**: **Settings → Languages**, tick **Translation review** in the language's row (next to its *Supertext code*) → **Save**. Untick it to turn it off again; nothing else changes.

The review service speaks Supertext's classic API only, for now: Translation review needs **Classic API** ticked. With the platform API, the column is hidden and every language is translated directly by Supertext; the ticks are kept for when you tick *Classic API* again.

- Translations into that language then go through Supertext's review service instead of directly to Supertext. It answers exactly like Supertext and passes everything on with your API key, so billing, languages, formal/informal and error messages stay the same. The other languages keep going directly to Supertext.
- The review service keeps every translation of your account. A text it has translated before gets the same translation again (without a new Supertext call), and once a reviewer has corrected it, the corrected text.
- **Corrections arrive with the next translation:** after a review, translate the items into that language again with *Update existing versions* ticked to write the corrections into the drafts. As always, updating overwrites manual changes in the version's draft, except images it has of its own (see the user guide → *Localized screenshots stay*).
- Reviewers get a review link for your site from Supertext; nothing to set up in HubSpot.
- The review service works with keys of the **live** Supertext API.
- *Export for translation* and *Import translation* don't use the review service. The API key check (and *Test connection*) still goes directly to Supertext.

Supertext sets the review service's address on the server (`SUPERTEXT_REVIEW_URL`, default: Supertext's review service). If it is turned off there, the *Translation review* column isn't shown.

## Version information

With **Send version information to Supertext** on, the app sends a short report to Supertext's support center (the Commando Center) when you save the settings, on the first visit to the app after connecting, after the app or Node.js was updated, and when the result of the API key check changes (for example a key Supertext rejects during a translation). It contains:

- the HubSpot account's ID as an address, `https://app.hubspot.com/settings/<account ID>` (an account may have several websites or none; no account name, domain, login or e-mail address);
- the app's name (`HubSpot-Supertext-Translation`) and version, `HubSpot`, and the Node.js and Supertext SDK versions;
- whether an API key is set and the result of the key check (`ok`, `invalid`, `missing`, `unreachable` or `error`, with the time and Supertext's HTTP status).

No content, no API key and no personal data. Being a hosted app, it has no ping address and sends no callback URL. Turn it off by unticking the setting and saving: then nothing at all is sent. Supertext can turn it off for all accounts on the server with `SUPERTEXT_VERSION_REPORTS=0` (the checkbox then can't be changed). The API key check itself runs either way.

**Send configuration to Supertext** (*Settings → Supertext support*): when you contact Supertext support, this button sends, in one report, the account's languages with the Supertext language each is sent as. Being a hosted app, there are no plugins to list. Nothing else is sent, and nothing at all while version information is off.

## Who can translate

Everyone who has connected the HubSpot account in the app. The app acts with the access you granted at install, not with each person's HubSpot permissions.

## Translation files (export and import)

Editors can download an item's texts as an XLIFF 1.2 or HTML file (*Translate → Export for translation*), have it translated anywhere, and import the translated file (*Import translation* in the top bar); see the [user guide](USER_GUIDE.md#export-for-translation-and-import-a-translated-file). There is nothing to configure. It is offered only while no Supertext API key is configured for the account (its own or the server's, for either API): with a key, Supertext translates and both are hidden.

- **Who:** everyone who can translate in the app (see *Who can translate*). Files can only be imported into the HubSpot account they were exported from, and only for the languages chosen under Settings.
- **Uploads:** at most 10 MB, refused before they are read; read in memory and never stored. Only files exported by this app are accepted, and translations may only use the formatting and the personalization tokens of the current original.

## Updating

Nothing to do: the app runs on Supertext's servers and is updated there. The settings page shows the current version.

## Connecting again

**Settings → HubSpot → Connect HubSpot again** goes through HubSpot's connection screen once more and keeps everything: the API key, the settings, the languages, the history and the links. Use it when the app asks for a permission it didn't have yet: the knowledge base after it was added to your HubSpot subscription, or publishing articles for *Publish translations right away* if that permission was left out. The settings say *Publishing articles is not allowed yet* when that is the case.

## Disconnecting

**Settings → Disconnect HubSpot** removes the app from your HubSpot account (it disappears from Settings → Integrations → Connected apps, and HubSpot emails your account's admins) and deletes your settings, the stored tokens and API key and the list of translations. Language versions already made stay in HubSpot.

If you uninstall the app in HubSpot instead (Settings → Integrations → Connected apps), the app notices within a day: HubSpot refuses its access from then on. Your settings, the API key and the history are kept for **30 days**, so connecting again in that time brings everything back; after 30 days they are deleted.

## Troubleshooting

| Message | Cause / fix |
| --- | --- |
| *Your session has expired* | Connect HubSpot again on the start page. |
| *HubSpot access wasn't granted* | You declined on HubSpot's page. Click **Connect HubSpot** again. |
| *HubSpot refused the connection* | The app was uninstalled in HubSpot, or its access was revoked. Connect again. |
| *HubSpot refused the request …* | The account's subscription doesn't include this kind of content (for example multi-language pages without Professional), or the app lacks the scope. HubSpot's own message is shown in brackets. |
| *The knowledge base isn't connected* | The account has no Service Hub Professional or Enterprise, or the knowledge base access was left out at install. Connect HubSpot again and allow it. |
| *The blog has no “fr-ch” version in HubSpot yet …* | Add a language variation of the blog for that language in HubSpot (Settings → Content → Blog), then translate again. The app checks this with HubSpot before translating, so nothing is sent to Supertext for that language. |
| *The knowledge base has no “de-ch” version in HubSpot yet …* | Add the language to the knowledge base in HubSpot: Settings → Content → Knowledge Base → the second dropdown at the top → *Add/edit multi-language variations* → *Add multi-language variation*. Nothing is sent to Supertext for a language the knowledge base doesn't have. |
| *The item has no language in HubSpot …* | Set the page's language in HubSpot (page settings), or set *Language of your content* under Settings. |
| *Add your Supertext API key* / *No Supertext API key configured* | Enter the key under Settings (step 3). |
| *API key checked: the connection to Supertext works.* | All good. |
| *Supertext rejected the API key …* | The saved key is wrong or revoked: copy the whole key again, or generate a new one at [supertext.com → Integrations → API](https://www.supertext.com/en/integrations/api) (Admin role required). No Supertext account yet? Create one at [supertext.com](https://www.supertext.com/person/en/account/signin). |
| *No API key is set yet …* | Enter the key under Settings and save. |
| *The API key couldn't be checked because Supertext can't be reached* | A network problem or a Supertext outage; the settings are saved. Click **Test connection** later. |
| *The API key couldn't be checked: Supertext answered with an error (…)* | Supertext answered unexpectedly (the HTTP status is shown); the settings are saved. Try again later and contact Supertext support if it stays. |
| *Authentication failed* | The key is wrong or revoked. Check it with **Test connection**; if needed, generate a new one at [supertext.com → Integrations → API](https://www.supertext.com/en/integrations/api) (Admin role required). |
| *Authentication failed* only for languages with *Translation review* | The review service only works with keys of the live Supertext API; untick *Translation review* for those languages. |
| Reviewers' corrections don't show up in HubSpot | They arrive with the next translation: translate the item into that language again with *Update existing versions* ticked. Check that the language's *Translation review* is ticked under Settings → Languages. |
| *Choose your languages* | No languages are ticked under Settings → Languages. |
| *These languages have no Supertext code yet …* / *The language “fr-be” has no Supertext code yet, so nothing was sent* | Choose the language's code in its *Supertext code* dropdown under Settings → Languages (it shows *— choose —*), for example `fr-FR` for `fr-be` (`unsupported_language`: nothing is sent to Supertext for that language until it has one). |
| *Supertext doesn't know … as the language of your content* | Enter that language's Supertext code (e.g. `en-US` for English) or choose *Let Supertext detect it*. |
| *Saved, except these codes, which aren't Supertext codes …* | Pick a code from the dropdown (e.g. `de-CH`, `es`, `zh-Hans`). |
| *Supertext offers no formal or informal address for this language* | Set the form of address to *Let Supertext decide*. |
| *Supertext doesn't translate into …* | Check the language's Supertext code under Settings → Languages. |
| *Too many requests to Supertext / HubSpot* | The rate limit was still exceeded after 4 automatic retries. Wait a moment and start again. |
| *Your Supertext translation limit is exceeded* | Your Supertext plan's volume is used up (Classic API). |
| *Your Supertext credit is used up* | The platform API's credit is used up: top up the Supertext account at supertext.com, then translate again. |
| *Supertext refused the request* | The platform API didn't accept a language pair or option: check the language's Supertext code and the form of address. Supertext's own explanation is shown in brackets. |
| *Supertext rejected the API key* after changing *Classic API* | The two APIs use different keys: a workspace key (`st_live_…`, from [platform.supertext.com → Settings → Integrations → API keys](https://platform.supertext.com/en/settings/integrations)) for the platform API, a key from supertext.com → Integrations → API for the Classic API. Enter the matching key, or change the checkbox back. |
| *Saved as a draft, not published: To publish knowledge base articles, connect HubSpot again …* | The app isn't allowed to publish articles (the permission was left out when HubSpot was connected). Use *Connect HubSpot again* under Settings → HubSpot and allow it. |
| *Saved as a draft, not published: … must have an author* / *… must have a featured image* | HubSpot only publishes blog posts with an author and a featured image. Set them on the original (new versions take them over) or on the version, then publish it in HubSpot or translate again. |
| *Saved as a draft, not published: HubSpot refused …* | HubSpot didn't let the app publish the version (subscription, permissions, a required field); it is a draft: publish it in HubSpot. |
| *The app restarted during the translation* | Start the translation again; languages already done are kept. |
| *Select at most 50 items at a time.* | A batch takes up to 50 items; translate more in several runs. |
| An item made in HubSpot a moment ago isn't in the list | The list is kept for a minute: click **Reload the list** below it. |
| *The list shows the 5,000 most recently updated items* | The account has more items of this kind than the list loads; older ones aren't listed on the Translate page. Saving an item in HubSpot moves it to the top of the list. |

## Privacy and security

- The texts you translate are sent to Supertext (api.supertext.com, or api-platform.supertext.com with *Classic API* unticked; the staging or testing address with another *Environment*) and, for documents, deleted there right after download (they expire after 24 hours anyway). For languages with [Translation review](#translation-review) on, they go through Supertext's review service, which keeps the translations so reviewers can correct them.
- The app stores per HubSpot account: the account's ID and domain, the granted scopes, the OAuth tokens and the Supertext API key (both encrypted), the settings above, which email copy belongs to which email and language (and the IDs of the other versions it made), and the history of translations (item names and results, shown on the *History* tab). All of it is deleted when you disconnect, or 30 days after the app was uninstalled in HubSpot (90 days if the app can no longer read the stored connection after a change on Supertext's side). It doesn't store your content or any contact data.
- With *Send version information to Supertext* on, the reports described under *Version information* go to Supertext's support center; never content, the API key or personal data.
- The app reads content and creates and edits drafts of language versions. It publishes pages, posts and articles only with *Publish translations right away* on, and never sends an email.
