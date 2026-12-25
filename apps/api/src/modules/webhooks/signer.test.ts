import { describe, expect, test } from 'bun:test';
import { signWebhookPayload, verifyWebhookSignature } from './signer';

describe('Webhook HMAC-SHA256 Signer', () => {
  test('signs and verifies payload with timing-safe comparison', () => {
    const secret = 'whsec_test_secret_key';
    const payload = JSON.stringify({ event: 'content.published', id: 'c1' });
    const sig = signWebhookPayload(secret, payload);

    expect(verifyWebhookSignature(secret, payload, sig)).toBe(true);
    expect(verifyWebhookSignature(secret, payload + 'tampered', sig)).toBe(false);
    expect(verifyWebhookSignature('wrong_secret', payload, sig)).toBe(false);
  });
});
