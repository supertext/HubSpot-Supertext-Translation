import { describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY, PERMISSIONS_POLICY } from '../src/app.js';
import { Thumb } from '../src/views/images.js';
import { MAX_BODY_BYTES, RateLimiter } from '../src/auth/limits.js';
import { encryptionKeys } from '../src/config.js';
import { checkInstalls } from '../src/hubspot/installs.js';
import type { Store } from '../src/store/store.js';
import type { TokenManager } from '../src/hubspot/tokens.js';
import { Secrets } from '../src/store/store.js';
import { MAX_RUNNING_JOBS } from '../src/translation/jobs.js';
import { setup, STANDARD_SETTINGS } from './helpers.js';

describe('security headers and image addresses', () => {
  it('sends a strict Content-Security-Policy on every page', async () => {
    const env = setup();
    const response = await env.request('/');
    const csp = response.headers.get('content-security-policy') ?? '';
    expect(csp).toBe(CONTENT_SECURITY_POLICY);
    for (const part of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"]) {
      expect(csp).toContain(part);
    }
    expect(csp).not.toContain('unsafe-inline');
    expect(response.headers.get('permissions-policy')).toBe(PERMISSIONS_POLICY);
    expect(response.headers.get('reporting-endpoints')).toBe('csp="https://pluginhealth.supertext.com/api/v1/csp-report"');
    expect(csp).toContain('report-to csp');
    expect(PERMISSIONS_POLICY).toContain('camera=()');
  });

  it('shows only HTTPS image addresses as thumbnails, anything else as text', async () => {
    const html = async (src: string) => (await Thumb({ src, label: 'Original' })).toString();
    expect(await html('https://cdn.example/a.png')).toContain('<img src="https://cdn.example/a.png"');
    for (const src of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'http://cdn.example/a.png', '//cdn.example/a.png']) {
      const out = await html(src);
      expect(out).not.toContain('<img');
      expect(out).not.toContain('href=');
      expect(out).toContain('<code class="image-src">');
    }
  });
});

describe('stored secrets', () => {
  it('encrypts with the current key and names it', () => {
    const secrets = new Secrets(['new-key', 'old-key']);
    const value = secrets.encrypt('refresh-token');
    expect(value.startsWith(`v2:${secrets.currentKeyId}:`)).toBe(true);
    expect(value).not.toContain('refresh-token');
    expect(secrets.decrypt(value)).toBe('refresh-token');
    expect(secrets.isCurrent(value)).toBe(true);
  });

  it('still opens values of a previous key and of the format before key IDs', () => {
    const old = new Secrets('old-key');
    const stored = old.encrypt('api-key');
    const rotated = new Secrets(['new-key', 'old-key']);
    expect(rotated.decrypt(stored)).toBe('api-key');
    expect(rotated.isCurrent(stored)).toBe(false);
    // v1: iv:tag:data without a key ID (versions before 1.5).
    const v1 = ['v1', ...stored.split(':').slice(2)].join(':');
    expect(rotated.decrypt(v1)).toBe('api-key');
  });

  it("logs, and reads as empty, a value no configured key opens", () => {
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args.join(' '));
    try {
      const stored = new Secrets('lost-key').encrypt('token');
      expect(new Secrets('other-key').decrypt(stored)).toBe('');
      expect(String(errors[0])).toContain('APP_ENCRYPTION_KEY_PREVIOUS');
      expect(String(errors[0])).not.toContain('token');
    } finally {
      console.error = original;
    }
  });

  it('tells a value no key opens apart from an empty one', () => {
    const stored = new Secrets('lost-key').encrypt('token');
    const other = new Secrets('other-key');
    expect(other.unreadable(stored)).toBe(true);
    expect(other.unreadable('')).toBe(false);
    // Readable again once the key it was stored with is configured.
    expect(new Secrets(['other-key', 'lost-key']).unreadable(stored)).toBe(false);
    expect(new Secrets('other-key').unreadable('not-a-secret')).toBe(true);
  });

  it('keeps the tokens of an account whose key is missing, instead of erasing them', async () => {
    // APP_ENCRYPTION_KEY rotated without APP_ENCRYPTION_KEY_PREVIOUS: the ciphertext is still
    // there and opens again once the key comes back, so the daily check must not touch it.
    const touched: string[] = [];
    const store = {
      accountStates: async () => [{ accountId: '42', connected: false, unreadable: true }],
      saveTokens: async (accountId: string) => void touched.push(`saveTokens ${accountId}`),
      deleteAccount: async (accountId: string) => void touched.push(`deleteAccount ${accountId}`),
    } as unknown as Store;
    const tokens = {
      source: () => {
        throw new Error('the daily check must not refresh an account it cannot decrypt');
      },
    } as unknown as TokenManager;

    const warnings: unknown[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
    try {
      const result = await checkInstalls({ store, tokens });
      expect(result).toEqual({ checked: 0, uninstalled: [], deleted: [], unreadable: ['42'] });
    } finally {
      console.warn = original;
    }
    expect(touched).toEqual([]);
    expect(String(warnings[0])).toContain('APP_ENCRYPTION_KEY_PREVIOUS');
  });

  it('puts APP_ENCRYPTION_KEY first, then the previous keys and the client secret', () => {
    expect(encryptionKeys({ encryptionKey: 'k', previousEncryptionKeys: ['p1', 'p2'], hubspotClientSecret: 'cs' })).toEqual(['k', 'p1', 'p2', 'cs']);
    expect(encryptionKeys({ encryptionKey: '', previousEncryptionKeys: [], hubspotClientSecret: 'cs' })[0]).toBe('cs');
  });
});

describe('limits and headers', () => {
  it('sends HSTS over HTTPS', async () => {
    const env = setup();
    expect((await env.request('/')).headers.get('strict-transport-security')).toBe('max-age=31536000');
  });

  it('refuses request bodies over 1 MB, except the import', async () => {
    const env = setup();
    await env.connect();
    const big = 'x'.repeat(MAX_BODY_BYTES + 1);
    const response = await env.request('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-csrf-token': await env.csrf() }, body: JSON.stringify({ big }) });
    expect(response.status).toBe(413);
  });

  it('allows Test connection 10 times a minute per account', async () => {
    const env = setup();
    await env.connect();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await env.api('POST', '/api/test', { apiKey: 'typed-key' })).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it(`runs at most ${MAX_RUNNING_JOBS} translations of an account at once`, async () => {
    const env = setup();
    await env.connect();
    await env.saveSettings(STANDARD_SETTINGS);
    // Sent together, as several tabs could.
    const responses = await Promise.all(
      Array.from({ length: MAX_RUNNING_JOBS + 2 }, () => env.api('POST', '/api/jobs', { kind: 'site-page', itemIds: ['101'], languages: ['de-ch'] })),
    );
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 200).length).toBe(MAX_RUNNING_JOBS);
    expect(statuses.filter((s) => s === 429).length).toBe(2);
    await env.settle();
    expect((await env.api('POST', '/api/jobs', { kind: 'site-page', itemIds: ['101'], languages: ['de-ch'] })).status).toBe(200);
    await env.settle();
  });

  it('counts calls per key within the window', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    expect([limiter.take('a'), limiter.take('a'), limiter.take('a'), limiter.take('b')]).toEqual([true, true, false, true]);
    now = 1001;
    expect(limiter.take('a')).toBe(true);
  });
});

describe('cookies', () => {
  it('sets and deletes every cookie with HttpOnly and SameSite', async () => {
    const env = setup();
    const lang = (await env.request('/?lang=de')).headers.get('set-cookie') ?? '';
    expect(lang).toMatch(/^__Host-st_locale=de/);
    expect(lang).toMatch(/HttpOnly/);
    expect(lang).toMatch(/SameSite=Lax/);
    const start = (await env.request('/oauth/start')).headers.get('set-cookie') ?? '';
    expect(start).toMatch(/__Secure-st_oauth_state=.*HttpOnly.*SameSite=Lax/);
    const callback = await env.connect();
    const cleared = callback.headers.get('set-cookie') ?? '';
    expect(cleared).toMatch(/st_oauth_state=;.*HttpOnly/);
    const csrf = await env.csrf();
    const out = await env.request('/logout', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf }).toString() });
    expect(out.headers.get('set-cookie') ?? '').toMatch(/__Host-st_session=;.*HttpOnly.*SameSite=Lax/);
    expect(out.headers.get('clear-site-data')).toBe('"cache", "storage"');
  });
});

describe('stored secrets: authentication tag', () => {
  it('refuses a value whose tag was shortened', () => {
    const original = console.error;
    console.error = () => undefined;
    try {
      const secrets = new Secrets('key');
      const parts = secrets.encrypt('token').split(':');
      parts[3] = Buffer.from(parts[3], 'base64').subarray(0, 4).toString('base64');
      expect(secrets.decrypt(parts.join(':'))).toBe('');
    } finally {
      console.error = original;
    }
  });
});

describe('security.txt', () => {
  it('names where to report a vulnerability, with an expiry in the future', async () => {
    const env = setup();
    const response = await env.app.request('/.well-known/security.txt');
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('Contact: mailto:support@supertext.com');
    expect(Date.parse(/Expires: (\S+)/.exec(text)![1])).toBeGreaterThan(Date.now());
  });
});
