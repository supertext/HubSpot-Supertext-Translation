import { beforeEach, describe, expect, it } from 'vitest';
import { forgetAvailability, isPublicUrl, keyTag } from '../src/translation/reviews.js';
import { PORTAL_ID, setup, STANDARD_SETTINGS, V2_SETTINGS } from './helpers.js';

type Env = ReturnType<typeof setup>;

const version = (env: Env, sourceId: string, language: string) =>
  env.hubspot.items('site-page').find((item) => item.language === language && item.translatedFromId === sourceId);

/** A public address, so the app registers Supertext's webhook (app.test isn't one). */
const APP_URL = 'https://hubspot-app.example.org';

async function platform() {
  const env = setup({ APP_URL });
  await env.connect();
  await env.saveSettings(V2_SETTINGS);
  return env;
}

async function quote(env: Env, body: Record<string, unknown> = {}) {
  const response = await env.api('POST', '/api/reviews/quote', { kind: 'site-page', itemIds: ['101'], languages: ['de-ch'], ...body });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> & { token?: string; error?: { code?: string; message?: string } } };
}

describe('expert review', () => {
  beforeEach(() => forgetAvailability());

  it('is offered only with the platform API', async () => {
    const env = setup();
    await env.connect();
    await env.saveSettings(STANDARD_SETTINGS);
    expect(await (await env.request('/?kind=site-page')).text()).not.toContain('id="review-section"');
    const refused = await quote(env);
    expect(refused.status).toBe(400);
    expect(refused.json.error?.code).toBe('reviewNeedsPlatform');

    await env.saveSettings(V2_SETTINGS);
    expect(await (await env.request('/?kind=site-page')).text()).toContain('id="review-section"');
  });

  it('prices Optimise your review as soon as it is ticked, and orders with the briefing written by then', async () => {
    const env = await platform();
    // The page asks for the price by itself: no Get price button.
    const page = await (await env.request('/?kind=site-page')).text();
    expect(page).toContain('id="review-section"');
    expect(page).not.toContain('id="review-quote"');

    const priced = await quote(env, { optimise: true });
    expect(priced.status).toBe(200);
    expect(priced.json.summary).toMatch(/Expert review, optimised/);
    // No briefing yet: refused, and the price stays valid.
    const without = await env.api('POST', '/api/reviews', { token: priced.json.token });
    expect(without.status).toBe(400);
    expect(((await without.json()) as { error: { code: string } }).error.code).toBe('reviewNeedsBriefing');
    expect(env.supertext.fused.orders.size).toBe(0);
    // With the briefing: ordered with it, never with the placeholder the price was got with.
    const ordered = await env.api('POST', '/api/reviews', { token: priced.json.token, briefing: 'Friendly, for chocolate lovers.' });
    expect(await ordered.json()).toMatchObject({ ordered: 1 });
    const [[, order]] = [...env.supertext.fused.orders];
    expect(order.briefing).toBe('Friendly, for chocolate lovers.');

    // Recent translations lists it among the translations, marked and with its status.
    const recent = await (await env.request('/?kind=site-page')).text();
    expect(recent).toMatch(/<tr class="review-row">[^]*?<a href="\/history#reviews">About us<\/a>[^]*?Expert review, optimised[^]*?DE-CH[^]*?With the expert · expected /);

    // Unticked: Verification, without a briefing.
    const plain = await quote(env, { itemIds: ['102'] });
    expect(plain.json.summary).toMatch(/\(Expert review\)/);
  });

  it('says when a language has no expert review yet, and leaves such languages out of a quote', async () => {
    const env = setup({ APP_URL });
    await env.connect();
    await env.saveSettings([...V2_SETTINGS, ['target', 'nl']]);
    const none = await quote(env, { languages: ['nl'], optimise: true });
    expect(none.status).toBe(400);
    expect(none.json.error).toMatchObject({ code: 'reviewUnavailable', message: 'Expert review is not available yet for this language combination.' });
    expect(env.supertext.fused.quotes).toBe(0);
    // With a language that has it: quoted, the other one named as left out.
    const some = await quote(env, { languages: ['nl', 'de-ch'] });
    expect(some.status).toBe(200);
    expect(String(some.json.skipped)).toContain('Dutch: Expert review is not available yet');
    // The page can hide Optimise your review and the briefing for it.
    expect(await (await env.request('/?kind=site-page')).text()).toContain('<div id="review-options">');
  });

  it('says which chosen languages have no expert review before any item is chosen', async () => {
    const env = setup({ APP_URL });
    await env.connect();
    await env.saveSettings([...V2_SETTINGS, ['target', 'nl']]);
    const ask = async (languages: string[]) =>
      (await (await env.api('POST', '/api/reviews/availability', { languages, sources: ['en'] })).json()) as { unavailable: string[]; all: boolean; message: string };
    expect(await ask(['nl'])).toEqual({ unavailable: ['nl'], all: true, message: 'Expert review is not available yet for this language combination.' });
    expect(await ask(['nl', 'de-ch'])).toEqual({ unavailable: ['nl'], all: false, message: 'Expert review is not available yet for: Dutch.' });
    expect(await ask(['de-ch'])).toEqual({ unavailable: [], all: false, message: '' });
    expect(env.supertext.fused.quotes).toBe(0);
  });

  it('treats a refusal from Supertext like a pair without expert review', async () => {
    const env = setup({ APP_URL });
    await env.connect();
    await env.saveSettings([...V2_SETTINGS, ['target', 'sv']]);
    // The stand-in lists Swedish under /features but refuses its Optimisation, like the live API for some pairs.
    const refused = await quote(env, { languages: ['sv'], optimise: true });
    expect(refused.status).toBe(400);
    expect(refused.json.error?.code).toBe('reviewUnavailable');
    const mixed = await quote(env, { languages: ['sv', 'de-ch'], optimise: true });
    expect(mixed.status).toBe(200);
    expect(String(mixed.json.skipped)).toContain('Swedish: Expert review is not available yet');
  });

  it('names the language an item was left out for', async () => {
    const env = await platform();
    const priced = await quote(env, { languages: ['de-ch'] });
    expect(await (await env.api('POST', '/api/reviews', { token: priced.json.token })).json()).toMatchObject({ ordered: 1 });
    const again = await quote(env, { languages: ['de-ch', 'fr-ch'] });
    expect(again.status).toBe(200);
    expect(again.json.skipped).toEqual([expect.stringMatching(/ → German \(Switzerland\): An expert review into this language is already on its way\.$/)]);
  });

  it('quotes, orders once, and writes the delivered review through the signed webhook', async () => {
    const env = await platform();
    const priced = await quote(env, { briefing: 'Keep "Bean-to-Bar" in English.' });
    expect(priced.status).toBe(200);
    expect(priced.json.summary).toMatch(/CHF.*48.*Expert review, optimised/);
    expect(env.supertext.fused.quotes).toBe(1);

    const ordered = await env.api('POST', '/api/reviews', { token: priced.json.token });
    expect(await ordered.json()).toMatchObject({ ordered: 1 });
    // The same price orders once.
    const again = await env.api('POST', '/api/reviews', { token: priced.json.token });
    expect(again.status).toBe(400);
    expect(env.supertext.fused.orders.size).toBe(1);
    const [[translationId, order]] = [...env.supertext.fused.orders];
    expect(order.briefing).toBe('Keep "Bean-to-Bar" in English.');

    // Registered once for the app's address; the secret is stored, not shown.
    expect(env.supertext.webhooks.size).toBe(1);
    const [[webhookId, hook]] = [...env.supertext.webhooks];
    expect(hook.url).toBe(`${APP_URL}/webhooks/reviews/${PORTAL_ID}`);
    expect(hook.eventTypes).toEqual(['translation.fused_file.completed', 'translation.fused_file.failed']);

    // Already on its way: not quoted again.
    const twice = await quote(env);
    expect(twice.status).toBe(400);

    // An unsigned call changes nothing.
    const forged = await env.request(`/webhooks/reviews/${PORTAL_ID}`, { method: 'POST', body: JSON.stringify({ type: 'translation.fused_file.completed', data: { translation_id: translationId } }) });
    expect(forged.status).toBe(401);
    expect(version(env, '101', 'de-ch')).toBeUndefined();

    order.status = 'completed';
    const event = env.supertext.signedEvent(webhookId, 'translation.fused_file.completed', { translation_id: translationId });
    const delivered = await env.request(`/webhooks/reviews/${PORTAL_ID}`, { method: 'POST', headers: event.headers, body: event.body });
    expect(delivered.status).toBe(200);
    await env.settle();

    const german = version(env, '101', 'de-ch')!;
    expect(german.name).toBe('Über uns');
    expect(german.htmlTitle).toBe('Über Swiss Chocolate Co.');
    const [review] = await env.store.reviews(PORTAL_ID, 10);
    expect(review).toMatchObject({ status: 'written', service: 'Optimisation', currency: 'CHF', price: 48 });
    expect(review.items[0]).toMatchObject({ itemId: '101', state: 'created' });

    const history = await (await env.request('/history')).text();
    expect(history).toContain('id="reviews"');
    expect(history).toContain('Written');
  });

  it('writes with Update status when Supertext can not call the app, and reports failures', async () => {
    const env = await platform();
    const priced = await quote(env, { languages: ['de-ch', 'fr-ch'] });
    expect(priced.json.summary).toMatch(/\(Expert review\)/);
    await env.api('POST', '/api/reviews', { token: priced.json.token });
    const orders = [...env.supertext.fused.orders.values()];
    expect(orders.map((o) => o.target).sort()).toEqual(['de-CH', 'fr-CH']);
    orders.find((o) => o.target === 'de-CH')!.status = 'completed';
    orders.find((o) => o.target === 'fr-CH')!.status = 'failed';

    const form = new URLSearchParams([['csrf', await env.csrf()]]);
    const checked = await env.request('/reviews/check', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
    expect(checked.headers.get('location')).toContain('reviews=checked');
    expect(version(env, '101', 'de-ch')!.name).toBe('Über uns');
    expect(version(env, '101', 'fr-ch')).toBeUndefined();
    const reviews = await env.store.reviews(PORTAL_ID, 10);
    expect(reviews.map((r) => [r.language, r.status]).sort()).toEqual([
      ['de-ch', 'written'],
      ['fr-ch', 'failed'],
    ]);
  });

  it('accepts only public https addresses for the webhook, and tags keys without keeping them', () => {
    expect(isPublicUrl('https://hubspot.supertext.com/webhooks/reviews/1')).toBe(true);
    expect(isPublicUrl('http://hubspot.supertext.com/x')).toBe(false);
    expect(isPublicUrl('https://127.0.0.1:8080/x')).toBe(false);
    expect(isPublicUrl('https://192.168.1.4/x')).toBe(false);
    expect(isPublicUrl('https://localhost/x')).toBe(false);
    expect(isPublicUrl('https://app.internal/x')).toBe(false);
    expect(keyTag('st_live_secret')).toHaveLength(16);
    expect(keyTag('st_live_secret')).not.toContain('secret');
  });
});
