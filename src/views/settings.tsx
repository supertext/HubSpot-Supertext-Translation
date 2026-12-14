import { KB_PUBLISH_SCOPE } from '../hubspot/content.js';
import type { ApiKeyCheck } from 'supertext-sdk/v1';
import type { Translator } from '../i18n/index.js';
import type { Account } from '../store/store.js';
import { Reporting } from '../reporting.js';
import { API_URLS, environmentOf, SUPERTEXT_ENVIRONMENTS } from '../config.js';
import {
  isLanguage,
  LANGUAGE_CODES,
  languageName,
  resolvedTarget,
  SUPERTEXT_TARGETS,
  suggestedTargets,
  suggestedTarget,
  supertextName,
  supertextSource,
  supportsPoliteness,
} from '../translation/languages.js';
import { releaseUrl, VERSION } from '../version.js';
import {
  API_KEY_URL,
  ApiKeyHelp,
  LANGUAGE_NAMES,
  Layout,
  Notice,
  PLATFORM_KEY_URL,
  PLATFORM_SIGNUP_URL,
  SIGNUP_URL,
  splitTemplate,
  type PageContext,
} from './layout.js';
import { LOCALES } from '../i18n/index.js';

/** The key check result in the interface language (the Commando Center's wording). */
export function keyCheckText(t: Translator, check: ApiKeyCheck, classic = true): string {
  const params = { status: check.httpStatus ?? check.errorCode ?? '?' };
  if (!classic && (check.status === 'invalid' || check.status === 'missing')) return t.t(`keyCheck.${check.status}.platform`, params);
  return t.t(`keyCheck.${check.status}`, params);
}

/**
 * The key check message with its links (new tab): "supertext.com" and "supertext.com → Integrations → API" for the
 * Classic API, "platform.supertext.com" and "platform.supertext.com → Settings → Integrations → API keys" for the platform API.
 */
export function KeyCheckMessage(props: { t: Translator; check: ApiKeyCheck; classic?: boolean }) {
  const classic = props.classic !== false;
  const links: Record<string, string> = classic
    ? { 'supertext.com → Integrations → API': API_KEY_URL, 'supertext.com': SIGNUP_URL }
    : { 'platform.supertext.com → Settings → Integrations → API keys': PLATFORM_KEY_URL, 'platform.supertext.com': PLATFORM_SIGNUP_URL };
  const pattern = classic
    ? /(supertext\.com → Integrations → API|supertext\.com)/
    : /(platform\.supertext\.com → Settings → Integrations → API keys|platform\.supertext\.com)/;
  const parts = keyCheckText(props.t, props.check, classic).split(pattern);
  return (
    <span class={`key-check ${props.check.status}`}>
      {parts.map((part) =>
        links[part] ? (
          <a href={links[part]} target="_blank" rel="noopener">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </span>
  );
}

/** The source language as Supertext knows it, or null when Supertext doesn't translate from it. */
function sourceOk(account: Account): boolean {
  try {
    supertextSource(account.sourceLanguage, account.languageCodes);
    return true;
  } catch {
    return false;
  }
}

export interface SettingsPageProps {
  ctx: PageContext;
  account: Account;
  /** The server's key applies to this account (SUPERTEXT_API_KEY or SUPERTEXT_API_KEY_V2 with SUPERTEXT_API_KEY_ACCOUNT). */
  serverKey: boolean;
  /** *Classic API* (API v1) for this account; see usesClassicApi in config.ts. */
  classicApi: boolean;
  /** Version reports are on for this account (the setting and SUPERTEXT_VERSION_REPORTS). */
  reportsEnabled: boolean;
  /** SUPERTEXT_VERSION_REPORTS decides, so the checkbox can't be changed. */
  reportsFixed: boolean;
  saved?: boolean;
  invalidCodes?: string;
  /** The account granted the knowledge base scopes. */
  knowledgeBase: boolean;
  /** Links between translations (Settings → Translation): how many, how many wait. */
  links: { all: number; waiting: number };
  /** A review service is set (SUPERTEXT_REVIEW_URL not empty): show the Translation review column. */
  review: boolean;
  /** The result of "Send configuration to Supertext" (after the redirect). */
  configResult?: 'sent' | 'off' | 'failed';
  /** This browser's interface language: chosen in the settings, or 'auto' (the browser's). */
  uiLanguage: 'auto' | (typeof LOCALES)[number];
}

export function SettingsPage(props: SettingsPageProps) {
  const { ctx, account } = props;
  const { t } = ctx;
  const heading = t.t('settings.heading');
  const [versionBefore, versionAfter] = splitTemplate(t.t('settings.about.version'), ['{version}']);
  const [accountBefore, accountAfter] = splitTemplate(t.t('settings.connection.account'), ['{account}']);
  // Chosen languages first, in their order; then all others by name.
  const others = LANGUAGE_CODES.filter((code) => !account.targets.includes(code)).sort((a, b) =>
    languageName(a, t.locale).localeCompare(languageName(b, t.locale), t.locale),
  );
  const ordered = [...account.targets.filter(isLanguage), ...others];
  const unmapped = account.targets.filter((code) => !resolvedTarget(code, account.languageCodes));
  const noPoliteness = account.targets.filter((code) => {
    const target = resolvedTarget(code, account.languageCodes);
    return target && !supportsPoliteness(target);
  });
  const names = (codes: string[]) => codes.map((code) => languageName(code, t.locale)).join(', ');
  const check = Reporting.lastCheck(account);

  return (
    <Layout ctx={ctx} title={heading}>
      <h1>{heading}</h1>
      {props.saved && !props.invalidCodes && <Notice tone="success">{t.t('settings.saved')}</Notice>}
      {props.invalidCodes && <Notice tone="warning">{t.t('settings.invalidCodes', { codes: props.invalidCodes })}</Notice>}
      {unmapped.length > 0 && <Notice tone="warning">{t.t('settings.languages.unmapped', { languages: names(unmapped) })}</Notice>}
      {account.sourceLanguage && !sourceOk(account) && (
        <Notice tone="warning">
          {t.t('settings.languages.sourceUnsupported', { language: languageName(account.sourceLanguage, t.locale) })}
        </Notice>
      )}

      <form method="post" action="/settings" class="settings">
        <input type="hidden" name="csrf" value={ctx.csrf} />

        <section class="card">
          <h2>{t.t('settings.apiKey.heading')}</h2>
          <div class="field api-key">
            <label for="api-key">{t.t('settings.apiKey.label')}</label>
            <div class="key-row">
              <input
                type="password"
                id="api-key"
                name="apiKey"
                autocomplete="off"
                placeholder={account.apiKey ? t.t('settings.apiKey.placeholderSaved') : t.t('settings.apiKey.placeholder')}
              />
              {account.apiKey && (
                <>
                  {/* Set by the link (public/app.js) after asking; a button of type submit here would answer Enter in the key field. */}
                  <input type="hidden" name="removeKey" value="" />
                  <button
                    type="button"
                    id="remove-key"
                    class="link-button"
                    title={t.t('settings.apiKey.removeHint')}
                    aria-describedby="remove-key-hint"
                    data-confirm={t.t('settings.apiKey.removeConfirm')}
                  >
                    {t.t('settings.apiKey.remove')}
                  </button>
                  <span id="remove-key-hint" hidden>
                    {t.t('settings.apiKey.removeHint')}
                  </span>
                </>
              )}
            </div>
          </div>
          <label class="inline">
            <input type="checkbox" name="classicApi" value="1" checked={props.classicApi} />
            {t.t('settings.apiKey.classic')}
          </label>
          <p class="help">{t.t('settings.apiKey.classicHint')}</p>
          <label class="field environment">
            <span>{t.t('settings.apiKey.environment')}</span>
            <span class="environment-row">
              <select name="environment">
                {SUPERTEXT_ENVIRONMENTS.map((env) => (
                  <option
                    value={env}
                    selected={environmentOf(account) === env}
                    data-classic-url={API_URLS.classic[env]}
                    data-platform-url={API_URLS.platform[env]}
                  >
                    {t.t(`settings.apiKey.environment.${env}`)}
                  </option>
                ))}
              </select>
              <code id="api-url">{API_URLS[props.classicApi ? 'classic' : 'platform'][environmentOf(account)]}</code>
            </span>
          </label>
          <div data-classic-only hidden={!props.classicApi}>
            <ApiKeyHelp t={t} classic={true} />
          </div>
          <div data-platform-only hidden={props.classicApi}>
            <ApiKeyHelp t={t} classic={false} />
          </div>
          {!account.apiKey && props.serverKey && <p class="muted">{t.t('settings.apiKey.server')}</p>}
          {check && (
            <p class="key-check-line" id="key-check">
              <strong>{t.t('settings.keyCheck.label')}</strong>{' '}
              <KeyCheckMessage t={t} check={check} classic={props.classicApi} />{' '}
              <span class="muted">
                {t.t('settings.keyCheck.at', {
                  time: new Date(check.checkedAt).toLocaleString(t.locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }),
                })}
              </span>
            </p>
          )}
          <div class="actions">
            <button type="button" id="test-button" data-testing={t.t('settings.testing')}>
              {t.t('settings.test')}
            </button>
            <span id="test-result" role="status"></span>
          </div>
        </section>

        <section class="card">
          <h2>{t.t('settings.languages.heading')}</h2>
          <p class="help">{t.t('settings.languages.text')}</p>
          <label class="field">
            <span>{t.t('settings.languages.source')}</span>
            <select name="sourceLanguage">
              <option value="" selected={!account.sourceLanguage}>
                {t.t('settings.languages.auto')}
              </option>
              {[...LANGUAGE_CODES]
                .sort((a, b) => languageName(a, t.locale).localeCompare(languageName(b, t.locale), t.locale))
                .map((code) => (
                  <option value={code} selected={account.sourceLanguage === code}>
                    {languageName(code, t.locale)}
                  </option>
                ))}
            </select>
          </label>
          <p class="help">{t.t('settings.languages.sourceHint')}</p>
          <h3>{t.t('settings.languages.targets')}</h3>
          <p class="help">{t.t('settings.languages.codeHint')}</p>
          <table class="codes" id="targets">
            <thead>
              <tr>
                <th></th>
                <th></th>
                <th>{t.t('settings.languages.code')}</th>
                {props.review && (
                  <th data-classic-only hidden={!props.classicApi}>
                    {t.t('settings.languages.review')}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {ordered.map((code) => {
                const chosen = account.targets.includes(code);
                const saved = account.languageCodes[code] ?? '';
                // The saved code, else the exact match or the SDK's default, else "— choose —".
                const selected = saved || suggestedTarget(code) || '';
                const suggested = suggestedTargets(code);
                const others = SUPERTEXT_TARGETS.filter((target) => !suggested.includes(target)).sort((a, b) =>
                  supertextName(a, t.locale).localeCompare(supertextName(b, t.locale), t.locale),
                );
                const option = (target: string) => (
                  <option value={target} selected={selected === target}>
                    {supertextName(target, t.locale)} ({target})
                  </option>
                );
                return (
                  <tr class={chosen ? 'chosen' : 'other'}>
                    <td class="check">
                      <input type="checkbox" name="target" value={code} id={`t-${code}`} checked={chosen} />
                    </td>
                    <td>
                      <label for={`t-${code}`}>{languageName(code, t.locale)}</label>
                      <span class="hs-code">{code}</span>
                    </td>
                    <td>
                      <select
                        name={`code:${code}`}
                        class={selected ? '' : 'missing'}
                        data-combobox
                        data-placeholder={t.t('settings.languages.search')}
                        data-no-match={t.t('settings.languages.noMatch')}
                        aria-label={`${t.t('settings.languages.code')}: ${languageName(code, t.locale)}`}
                      >
                        {!selected && (
                          <option value="" selected>
                            {t.t('settings.languages.choose')}
                          </option>
                        )}
                        {suggested.length > 0 && <optgroup label={t.t('settings.languages.suggested')}>{suggested.map(option)}</optgroup>}
                        <optgroup label={t.t('settings.languages.all')}>{others.map(option)}</optgroup>
                      </select>
                    </td>
                    {props.review && (
                      <td class="review" data-classic-only hidden={!props.classicApi}>
                        <label>
                          <input
                            type="checkbox"
                            name="review"
                            value={code}
                            checked={account.reviewLanguages.includes(code)}
                            aria-label={`${t.t('settings.languages.review')}: ${languageName(code, t.locale)}`}
                          />
                          <span class="review-label">{t.t('settings.languages.review')}</span>
                        </label>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {/* Translation review works with the Classic API only: hidden (kept as saved) while it is unchecked. */}
          {props.review && (
            <p class="help" data-classic-only hidden={!props.classicApi}>
              {t.t('settings.languages.reviewHint')}
            </p>
          )}
          <p class="help">{t.t('settings.languages.blogHint')}</p>
        </section>

        <section class="card">
          <h2>{t.t('settings.style.heading')}</h2>
          <label class="field">
            <span>{t.t('settings.style.label')}</span>
            <select name="tone">
              {(['default', 'more', 'less'] as const).map((tone) => (
                <option value={tone} selected={account.tone === tone}>
                  {t.t(`settings.style.${tone}`)}
                </option>
              ))}
            </select>
          </label>
          {account.tone !== 'default' && noPoliteness.length > 0 && (
            <p class="help">{t.t('settings.style.notOffered', { languages: names(noPoliteness) })}</p>
          )}
          <label class="inline">
            <input type="checkbox" name="translateUrls" value="1" checked={account.translateUrls} />
            {t.t('settings.style.urls')}
          </label>
          <p class="help">{t.t('settings.style.urlsHelp')}</p>
          <label class="inline">
            <input type="checkbox" name="publishTranslations" value="1" checked={account.publishTranslations} />
            {t.t('settings.style.publish')}
          </label>
          <p class="help">{t.t('settings.style.publishHelp')}</p>
          {account.publishTranslations &&
            account.scopes.includes('cms.knowledge_base.articles.write') &&
            !account.scopes.includes(KB_PUBLISH_SCOPE) && (
              <p class="help warning-text">
                {t.t('settings.style.publishKbScope')} <a href="/oauth/start">{t.t('settings.connection.reconnect')}</a>
              </p>
            )}
          <label class="inline">
            <input type="checkbox" name="translateLinks" value="1" checked={account.translateLinks} />
            {t.t('settings.style.links')} <span class="badge beta">{t.t('beta')}</span>
          </label>
          <p class="help">{t.t('settings.style.linksHelp')}</p>
          <p class="help">
            {t.t('settings.style.linkCount', { all: String(props.links.all), waiting: String(props.links.waiting) })}{' '}
            <a href={props.links.waiting > 0 ? '/links?status=waiting' : '/links'}>{t.t('settings.style.waitingList')}</a>
          </p>
        </section>

        <section class="card">
          <h2>{t.t('settings.ui.heading')}</h2>
          <label class="field">
            <span>{t.t('settings.ui.label')}</span>
            <select name="uiLanguage">
              <option value="auto" selected={props.uiLanguage === 'auto'}>
                {t.t('settings.ui.auto')}
              </option>
              {LOCALES.map((locale) => (
                <option value={locale} lang={locale} selected={props.uiLanguage === locale}>
                  {LANGUAGE_NAMES[locale]}
                </option>
              ))}
            </select>
          </label>
          <p class="help">{t.t('settings.ui.help')}</p>
        </section>

        <section class="card">
          <h2>{t.t('settings.reports.heading')}</h2>
          <label class="inline">
            <input
              type="checkbox"
              name="versionReports"
              value="1"
              checked={props.reportsEnabled}
              disabled={props.reportsFixed}
            />
            {t.t('settings.reports.label')}
          </label>
          <p class="help">{t.t('settings.reports.help')}</p>
          {props.reportsFixed && <p class="help muted">{t.t('settings.reports.fixed')}</p>}
          {/* A button of the separate form below (forms can't be nested). */}
          <p class="actions" data-supertext-send-configuration>
            <button type="submit" form="config-form" disabled={!props.reportsEnabled}>
              {t.t('settings.config.button')}
            </button>
            {props.configResult && (
              <span class={props.configResult === 'off' ? 'muted' : undefined} role="status">
                {t.t(props.configResult === 'sent' ? 'settings.config.sent' : props.configResult === 'off' ? 'settings.config.off' : 'settings.config.failed')}
              </span>
            )}
          </p>
          <p class="help">{t.t('settings.config.help')}</p>
        </section>

        <div class="actions">
          <button type="submit" class="primary">
            {t.t('settings.save')}
          </button>
        </div>
      </form>

      <form method="post" action="/settings/configuration" id="config-form" hidden>
        <input type="hidden" name="csrf" value={ctx.csrf} />
      </form>

      <section class="card connection">
        <h2>{t.t('settings.connection.heading')}</h2>
        <p>
          {accountBefore}
          <strong>{account.accountName || account.accountId}</strong>
          {/\.$/.test(account.accountName) && accountAfter.startsWith('.') ? accountAfter.slice(1) : accountAfter}
        </p>
        <p class="muted">
          {t.t(
            !props.knowledgeBase
              ? 'settings.connection.noKb'
              : account.scopes.includes(KB_PUBLISH_SCOPE)
                ? 'settings.connection.kb'
                : 'settings.connection.kbNoPublish',
          )}
        </p>
        <p>
          <a class="button" href="/oauth/start" id="reconnect">
            {t.t('settings.connection.reconnect')}
          </a>
        </p>
        <p class="help">{t.t('settings.connection.reconnectHint')}</p>
        <form method="post" action="/disconnect" id="disconnect-form" data-confirm={t.t('settings.connection.confirm')}>
          <input type="hidden" name="csrf" value={ctx.csrf} />
          <button type="submit" class="danger">
            {t.t('settings.connection.disconnect')}
          </button>
        </form>
        <p class="help">{t.t('settings.connection.disconnectHint')}</p>
      </section>

      <section class="card about">
        <h2>{t.t('settings.about.heading')}</h2>
        <p>
          {versionBefore}
          <a href={releaseUrl()} target="_blank" rel="noopener">
            {VERSION || '?'}
          </a>
          {versionAfter}
        </p>
      </section>
    </Layout>
  );
}
