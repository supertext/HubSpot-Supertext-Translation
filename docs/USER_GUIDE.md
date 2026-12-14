# User guide — Supertext Translation for HubSpot

For editors. Once the app is set up (see [INSTALLATION.md](INSTALLATION.md)), you turn a page, blog post, email or knowledge base article into one version per language. The versions appear in HubSpot as drafts; you review and publish them like any other content.

*Screenshots: the app's pages with a sample account (a Swiss chocolate shop that writes in English and translates into French, German and Italian for Switzerland).*

You log in with HubSpot: open the app and click **Connect HubSpot** (for an account that is already connected, this only logs you in). Your HubSpot login shows at the top right, with **Log out**. After 7 days the app asks you to log in again.

## Translate

1. Open the app and go to **Translate**.
2. Under **Choose what to translate**, pick the kind of content — *Website pages*, *Landing pages*, *Blog posts*, *Marketing emails* or *Knowledge base* — and tick the item, or several (see [Translate many items at once](#translate-many-items-at-once)). The list shows each item's state in HubSpot and its language, and for each of your languages whether it has a version already: a green check opens that version in HubSpot's editor, a dashed circle means *Not translated* (the legend under the list says so too). The language columns are headed by HubSpot's language codes (`DE-CH`, `FR-CH` …); point at one to see the language's name.
3. Under **Choose the languages**, tick the languages. The code next to each (e.g. `de-CH`) is the variant Supertext translates into.
4. Click **Translate into 2 languages with Supertext AI**.

   ![Translate with Supertext: Website pages, the page About us selected, no versions yet; French (Switzerland) and German (Switzerland) ticked, German and Italian (Switzerland) not; Update existing versions ticked, with its warning; the button Translate into 2 languages with Supertext AI](images/translate-page.png)

5. Each language takes a few seconds. The **Translation** box shows the result per language, with a link to each draft in HubSpot. You can leave the page meanwhile; the translation goes on.

   ![Translation of About us: Done: 2 created, 0 updated, 0 kept, 0 failed; French (Switzerland) and German (Switzerland) New version (draft), each with Open in HubSpot; Review the drafts in HubSpot and publish them when they are ready.](images/translate-results.png)

The list then shows the versions:

![The page list after translating: About us is Translated in the FR-CH and DE-CH columns, Not translated in DE and IT-CH](images/translated-state.png)

Marketing emails work the same way; each language gets its own copy of the email:

![Marketing emails: the Autumn newsletter translated into Italian (Switzerland), French (Switzerland) and German (Switzerland), three new versions, and the About us page under Recent translations](images/email-results.png)

The app's pages are in English, German, French or Italian, in your browser's language unless you choose another one under **Settings → Interface language** (for this browser only). They work on a phone too: on a small screen the list of content scrolls sideways to show all your languages.

![The translate page in German: Blogbeiträge, the post How we roast our cocoa beans selected, Sprachen auswählen and the button In 3 Sprachen mit Supertext übersetzen](images/translate-page-de.png)

## History

The **History** tab lists every translation started in the app, newest first, 50 per page: when, what (an item, or *About us and 4 more* for a batch), the kind, the languages and the outcome. Filter by kind of content, or show only translations **With failures** or still **Running**. Each translation shows who started it (*Started by …*, from translations made with version 1.5 on). Click a name to see its result per item and language, with *Open in HubSpot* links. The Translate page shows the last five under *Recent translations*, with a link to *All translations*, and its result box shows the latest translation of the tab you have open.

![History: four translations with date, name, kind, languages and Done: … created, updated, kept, failed; filters for the kind of content and All, With failures, Running](images/history.png)

## Translate many items at once

Tick up to **50 items** of one kind and translate them in one go: the button says, for example, **Translate 2 items into 3 languages with Supertext AI**. The box at the top of the table ticks every item on the page. The items are translated one after the other, each into all the ticked languages; the **Translation** box shows a row per item and a column per language, with a link to each draft. An item that fails (it was deleted in HubSpot, it is itself a language version, …) shows why in its row and the others still run.

![Translate with Supertext: the pages About us and Contact ticked, 2 items selected, and the button Translate 2 items into 3 languages with Supertext AI](images/translate-batch.png)

![Translation of About us and 1 more: Done: 4 created, 2 updated, 0 kept, 0 failed; a row per page and a column per language, each with Open in HubSpot](images/batch-results.png)

When the translation is done the page reloads with the same items ticked, so you can see their new versions in the list.

### Long lists

The list shows 50 items per page, the most recently changed first, with **Previous page** and **Next page** below it. To find items quickly:

- **Search by name or URL**: finds items whose name, address (slug) or ID contains all the words you type, on all pages.
- **Languages missing** shows only items that don't have a version in every one of your languages yet: the ones still to translate. **All languages done** shows the others.

The app loads the list from HubSpot once and keeps it for a minute, so searching and paging are quick. After a translation it is loaded again; for changes made in HubSpot just now, click **Reload the list**. It lists up to 5,000 items per kind (the most recently changed); older ones are not shown.

## Expert review

With the **platform API** (*Classic API* unticked under Settings), the Translate page has a third section, **Expert review** (in place of *Export for translation*, which is offered only without an API key): a Supertext expert checks and corrects the AI translation before it comes back.

1. Tick the items (up to 50) and the languages, as for a translation.
2. The price comes by itself: the app shows the price, the words, the service and the expected delivery, e.g. *CHF 48.00 for 820 words (Verification), expected by 8 December 2026 at 14:00.* Items that are left out (the language of the item itself, a review already on its way into that language) are listed below. The selected items go into one order per language. Changing the items or the languages asks for a new price.
3. Optionally tick **Optimise your review** for a more detailed review with stylistic fixes (*Optimisation*, a different price: it is recalculated as soon as you tick the box) and brief your reviewer on your tone, audience or brand voice in the box that appears. The briefing is needed for the order but doesn't change the price. Unticked, the expert **checks and corrects** the AI translation (*Verification*).
4. Click **Order for CHF 48.00** to order at that price. A price is valid for an hour and orders once; if it has run out, the app gets a new one for you to check.

When the expert is done, the versions are written into HubSpot like any translation (made if missing, overwriting existing drafts; published right away only with *Publish translations right away*). The **History** tab lists the expert reviews with their items, language, service, price and status (*With the linguist*, *Written*, *Failed* with the reason); **Update status** asks Supertext about the open ones, in case a delivery didn't reach the app. The latest ones also appear under *Recent translations* on the Translate page.

Expert review isn't offered for every language combination yet. Items left out of the price are listed below it with the language they were left out for, for example when an expert review of that item into that language is already on its way. As soon as you tick languages, the section names those without it (*Expert review is not available yet for: Dutch.*) and leaves them out of the price; if none of the chosen languages has it, the section says *Expert review is not available yet for this language combination.* and hides *Optimise your review* and the briefing.

## Export for translation and import a translated file

Instead of letting Supertext translate right away, you can download an item's texts as a file, have it translated elsewhere (by a translator, in a translation tool such as Trados, memoQ or Phrase, or in Supertext's web app) and import the translated file again. The versions are made exactly as with a Supertext translation. This doesn't use Supertext's API: it is offered while no Supertext API key is configured (neither yours nor one on the server, for either API). With a key, Supertext translates, and *Export for translation* and *Import translation* are hidden.

### Export

1. On **Translate**, tick one item (a file holds one item) and the languages, as for translating.
2. Under **3. Or: Export for translation**, choose the **File format**:
   - **XLIFF 1.2 (for translation tools)**: the better choice for translators and translation tools. One file holds all ticked languages; formatting and personalization tokens appear as protected tags the translator can move but not break.
   - **HTML (one language per file)**: for Supertext's web app or anyone who translates HTML. Tick exactly one language.
3. Click **Download file**. The file is called `hubspot-<item ID>-<language>.xlf` (or `.html`; with several languages `hubspot-<item ID>.xlf`).

   ![3. Or: Export for translation: File format XLIFF 1.2 (for translation tools) or HTML (one language per file), HTML chosen, and the button Download file](images/export-section.png)

The file holds exactly the texts the app would send to Supertext (see *What is translated*). If the item has none, you get *Nothing to translate.* and no file.

Send the file to your translator, or upload it to Supertext's web app. In an **HTML file**, the translator must leave the head (the `supertext:` lines), the `data-st-id` attributes and the `<span data-hs="…">` placeholders with your personalization tokens (such as `{{ contact.firstname }}`) alone, and translate only the text between the tags. An HTML file can't mark a text as "not translated": imported unchanged, it writes the original text into the language version.

### Import

1. Go to **Import translation** (top bar).
2. Choose the **Translated file (XLIFF or HTML)** (at most 10 MB). The file says which item and language it belongs to.
3. Leave **Also import texts whose source changed since the export** off, unless you want translations of texts that were edited in HubSpot after the export.
4. **Update existing versions** works as on the Translate page: ticked, an existing version's draft is replaced; unticked, that language is kept.
5. Click **Import translation**.

   ![Import translation: Translated file (XLIFF or HTML) with hubspot-201-de-ch.html chosen, Also import texts whose source changed since the export (not ticked), Update existing versions (ticked), the button Import translation](images/import-form.png)

The page then shows a summary per item and language, with a link to the draft in HubSpot:

![Imported files: Advent calendar 2026 (Landing pages), German (Switzerland), New version (draft), Imported: 5, Open in HubSpot](images/import-results.png)

| Line | Meaning |
| --- | --- |
| *New version (draft)* / *Draft updated* / *Version exists, kept* | What happened to the language version, as on the Translate page. |
| *Imported: n* | Texts written into the version. |
| *Skipped, source changed since the export: n* | The original text was edited after the export, so the translation may be outdated. Import again with the option ticked to use it anyway. |
| *Not translated in the file: n* | The file has no translation for these texts. |
| *Formatting changed, not imported: n* | The translation broke or added formatting (tags), or lost a personalization token. |
| *Not in the file: n* | Texts added to the item after the export. |

Texts that weren't imported keep what an existing version has there; in a new version they stay in the original language. Nothing is written when no text could be imported.

Errors instead of a summary: *This file isn't a valid XLIFF or HTML translation file.*, *This file wasn't exported by the Supertext app, or its header was removed.*, *The file is too large (at most 10 MB).*, *This file belongs to another system (…)* (exported from another Supertext plugin), *The item this file was exported from no longer exists.* (also for a file from another HubSpot account) and *The site has no language …* (the language was removed under Settings).

## Where the versions go

| Content | In HubSpot |
| --- | --- |
| Website pages, landing pages | A language variant of the page, in the same multi-language group: in HubSpot's page list it appears under the original, and the page editor's language switcher shows it. |
| Blog posts | A language variant of the post, in the blog of that language. The blog needs a language variant for it (your administrator sets that up); otherwise that language fails with HubSpot's message. |
| Marketing emails | A new email named after the original with the language code, for example *Autumn newsletter · DE-CH*, with its language set. Choose its recipients in HubSpot before you send it. |
| Knowledge base articles | A translation of the article, in the knowledge base's version for that language, at the same path. The knowledge base needs a multi-language variation for the language (your administrator sets that up); otherwise that language fails with a message saying so. The translation has no tags (HubSpot's tags belong to one language): add tags in that language in HubSpot if you use them. |

If your administrator turned on *Point links to the translated pages, posts and articles* (a beta), links between your pages, blog posts and knowledge base articles (and from emails to them) point to the version in the same language once it exists; links to an item not translated yet are updated when the app translates it. All of them are listed under **Links** in the app's top bar.

Everything is a **draft**: nothing is visible on your website or sent to anyone until you publish or send it in HubSpot.

## Existing versions

Languages that have a version already get a **fresh translation**: **Update existing versions** is ticked when the page opens, and the warning under it reminds you that changes made by hand in HubSpot are replaced (images a version has of its own stay, see below). A published page keeps its live version until you publish the new draft. To keep the versions you have (for example after editing a translation by hand), untick it: those languages are then **kept** (*Version exists, kept*) and only missing languages are translated.

![Update existing versions ticked, as it is when the page opens, with the warning that the drafts of the existing versions will be replaced, including changes made by hand in HubSpot](images/overwrite-warning.png)

An email copy that was sent already is never changed: the next translation makes a new copy.

### Localized screenshots stay

Images are the exception to "changes made by hand are replaced". If you put your own image into a translation (a screenshot of the German interface in the German article, say), updating that translation keeps it, as long as the original's image in that place hasn't changed. If the original's image was replaced in the meantime, the translation gets the new one and the result says *1 image to check*: open **Links/Images → Images**, filter *To check*, replace the image in HubSpot if needed and click **Mark as checked**.

![Images in translations: per image the language, the translation (Über uns, À propos de nous, Chi siamo), the original's image beside the translation's, and the status Own image or Same as the original; filters All, To check, Own image, Same as the original](images/images.png)

The page shows every image in the translations the app wrote: *Same as the original*, *Own image* (kept on updates) or *To check*, with the reason. An image added to the original simply appears in the translation on its next update. If images were added to or removed from a translation by hand, the app can't tell which is which: that update gives it the original's images and marks those that changed *to check*. Translations made before this (before 1.4) have no record yet: on their first update, an image that differs from the original's is kept and marked *to check*.

## Review and publish

Open the version in HubSpot (the *Open in HubSpot* link, or HubSpot's own lists), check the texts, the page title and meta description, the URL (a new version gets an address in its language, such as `/de-ch/ueber-uns` for `/about-us`, unless your administrator turned that off; check it before publishing, since it is hard to change once the page is live) and, for emails, the subject line, preview text and recipients. Then publish or send it as usual.

**Published right away:** if your administrator turned on *Publish translations right away* (Settings → Translation), the Translate page says *Translations are published right away* and website pages, landing pages, blog posts and knowledge base articles go live as soon as they are translated: the result says *New version (published)* or *Updated and published*. Check them in HubSpot afterwards. Marketing emails are never sent; they stay drafts. If publishing didn't work, the result says *Saved as a draft, not published* with the reason, and you publish that version in HubSpot yourself.

**Translation review:** if your administrator turned on *Translation review* for a language, reviewers (your colleagues or Supertext linguists) check and correct the translations on the website. Their corrections come into HubSpot the next time you translate the item into that language with *Update existing versions* ticked: after a review, translate it again. Texts reviewed once keep their corrected wording in later translations.

## What is translated

| | |
| --- | --- |
| Translated | Pages: name, page title, meta description, featured image alt text, and the text of their modules (rich text, headings, buttons, image alt texts, captions …). Blog posts: title, page title, meta description, body, summary, featured image alt text. Emails: subject line, preview text, the text of their modules, the plain-text version and the web version's title and description. Articles: title, subtitle, body, meta description. Bold, italics and links stay where they are; each paragraph is translated as a whole. |
| Kept as it is | HubL and personalization tokens such as `{{ contact.firstname }}` or `{{ unsubscribe_link }}` (put back exactly), link addresses, images, forms, CTAs, styles, layout, the email's sender |
| Not translated | Text in templates and global content (headers, footers), forms and CTAs themselves (translate them in HubSpot), HubDB tables, text marked `translate="no"` or with the class `notranslate`, URLs (slugs) |

The app never changes the original.

## When something goes wrong

The result shows the reason for each language that fails; the other languages (and, in a batch, the other items) still run. Authentication and limit problems stop the whole translation.

| Message | What to do |
| --- | --- |
| *Add your Supertext API key* | An administrator needs to enter the API key under Settings. |
| *Too many requests* | More than five translations of your account are running at once, or very many were started within a minute. Wait a minute and start it again. |
| *Authentication failed* | The API key is no longer valid; tell your administrator. |
| *The language “fr-be” has no Supertext code yet, so nothing was sent* | The language has no Supertext language yet (Supertext has no exact code for it and the app doesn't guess one); nothing was sent to Supertext for it, the other languages still ran. An administrator chooses its code in the *Supertext code* dropdown under Settings → Languages (for example `fr-FR`). On the Translate page such a language shows *No Supertext code yet*. |
| *Supertext offers no formal or informal address for this language* | An administrator sets the form of address to *Let Supertext decide* under Settings → Translation. |
| *Supertext doesn't translate into …* | An administrator checks the language's Supertext code under Settings → Languages. |
| *Supertext returned 2 of 3 personalization tokens or HubL tags; nothing was saved for this language.* | A token got lost in the translation, so nothing was saved (a lost `{{ contact.firstname }}` would show to readers). Translate that language again. |
| *The blog has no “fr-ch” version in HubSpot yet …* | The blog needs that language first: an administrator adds a language variation of the blog in HubSpot (Settings → Content → Blog). Nothing was translated or paid for that language; translate again afterwards. |
| *The knowledge base has no “it-ch” version in HubSpot yet …* | The knowledge base needs that language first: an administrator adds it in HubSpot (Settings → Content → Knowledge Base → *Add/edit multi-language variations*). Nothing was translated or paid for that language; translate again afterwards. |
| *This is a language version of another item* | Translate the original (primary) instead. |
| *The item no longer exists in HubSpot* | It was deleted or archived since the list was loaded; click **Reload the list**. |
| *Select at most 50 items at a time.* | Untick some items, or translate them in several runs. |
| *The item has no language in HubSpot …* | Set the page's language in HubSpot, or ask your administrator to set the language of your content. |
| *HubSpot refused the request …* | Your HubSpot subscription may not include this; tell your administrator. |
| *Too many requests* | Wait a moment and start again. Languages already done are kept. |
| *Your Supertext translation limit is exceeded* | Your Supertext plan's volume is used up; tell your administrator. |
| *Your Supertext credit is used up* | The Supertext account's credit is used up; tell your administrator, who can top it up at supertext.com. |
| *Supertext refused the request* | Supertext didn't accept the language or the form of address; tell your administrator, who can check the settings. |
| *Your session has expired* / *HubSpot refused the connection* | Connect HubSpot again on the app's start page. |

## Support

Questions, problems or ideas: use the [Supertext support form](https://integrations.supertext.com/en/support?platform=hubspot). Mention the version of HubSpot and of the plugin, what you did and what you expected; an error message helps a lot. You get an answer by email, in your language.
