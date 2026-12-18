import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderMediaUrl, validOrderMediaToken, serveOrderMedia } from '../src/lib/orderAttachments.js';
process.env.AUTH_SECRET = 'attachment-test-secret-only-000000000000';
const order = 'a'.repeat(24), file = 'b'.repeat(24);
test('customer media links are signed, scoped and expire', () => {
  const now = 1800000000000;
  const url = new URL(orderMediaUrl(order, file, now), 'https://example.test');
  const expires = url.searchParams.get('expires'), token = url.searchParams.get('token');
  assert.ok(validOrderMediaToken(order, file, expires, token, now));
  assert.equal(validOrderMediaToken(order, 'c'.repeat(24), expires, token, now), false);
  assert.equal(validOrderMediaToken('c'.repeat(24), file, expires, token, now), false);
  assert.equal(validOrderMediaToken(order, file, expires, token, Number(expires) + 1), false);
  assert.equal(validOrderMediaToken(order, file, expires, 'bad', now), false);
});
test('audio byte ranges include suffix, invalid ranges and complete reads', () => {
  const run = range => {
    const res = { code: 200, headers: {}, set(a, b) { Object.assign(this.headers, typeof a === 'string' ? { [a]: b } : a); return this; }, status(code) { this.code = code; return this; }, send(data) { this.data = data; return this; }, end() { return this; } };
    serveOrderMedia({ headers: { range } }, res, { data: Buffer.from('0123456789'), mimeType: 'audio/ogg' });
    return res;
  };
  assert.equal(run().data.toString(), '0123456789');
  assert.equal(run('bytes=2-4').data.toString(), '234');
  assert.equal(run('bytes=-3').data.toString(), '789');
  assert.equal(run('bytes=7-').data.toString(), '789');
  assert.equal(run('bytes=2-4').code, 206);
  for (const range of ['bytes=100-', 'bytes=4-2', 'bytes=-0', 'bytes=0-1,4-5', 'invalid']) assert.equal(run(range).code, 416);
});
