/** How far a webhook's timestamp may be from now, either way. */
export declare const WEBHOOK_TOLERANCE_SECONDS = 300;
/** A verified webhook event. `id` is the `webhook-id` header: de-duplicate on it (delivery is at least once). */
export interface WebhookEvent {
    id: string;
    type: string;
    timestamp: string;
    data: Record<string, unknown>;
}
export type WebhookHeaders = Headers | Readonly<Record<string, string | readonly string[] | undefined>>;
/**
 * Verifies a webhook request the Standard Webhooks way and returns its event
 * (spec/v2/webhooks.json). Pass the raw body exactly as received, before any JSON
 * parsing. Throws `invalid_webhook` if anything doesn't match.
 */
export declare function verifyWebhook(secret: string, headers: WebhookHeaders, rawBody: string, nowSeconds?: number): Promise<WebhookEvent>;
