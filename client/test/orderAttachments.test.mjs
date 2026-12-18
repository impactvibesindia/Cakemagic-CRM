import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
let vite, module;
before(async () => {
  vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' });
  module = await vite.ssrLoadModule('/src/features/orders/OrderAttachments.jsx');
});
after(async () => { await vite?.close(); });
test('validates upload types, empty/large files and per-kind limits', () => {
  const check = module.attachmentError;
  assert.equal(check({ type: 'image/png', size: 100 }, 'image', 0), '');
  assert.equal(check({ type: 'audio/webm;codecs=opus', size: 100 }, 'audio', 2), '');
  assert.match(check({ type: 'image/svg+xml', size: 100 }, 'image', 0), /JPG/);
  assert.match(check({ type: 'audio/mpeg', size: 0 }, 'audio', 0), /non-empty/);
  assert.match(check({ type: 'audio/mp4', size: 4000000 }, 'audio', 0), /3 MB/);
  assert.match(check({ type: 'image/png', size: 100 }, 'image', 5), /5 photos/);
  assert.match(check({ type: 'audio/mp4', size: 100 }, 'audio', 3), /3 recordings/);
});
test('remark editor has named controls, privacy notice and no implicit submit buttons', () => {
  const html = renderToStaticMarkup(createElement(module.default, { remarks: '', attachments: [], onChange() {}, onRemarks() {}, onBusy() {} }));
  for (const text of ['Shared with customer', 'Speak to text', 'Record audio', 'Upload photo', 'Upload audio', 'Ask permission']) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(!/<button(?![^>]*type="button")/.test(html));
  assert.match(html, /htmlFor="customer-order-remark"|for="customer-order-remark"/);
});
test('saved remarks render safely with audio playback and reference photos', () => {
  const html = renderToStaticMarkup(createElement(module.CustomerAttachments, { remarks: '<script>alert(1)</script>', attachments: [{ file: 'abc', kind: 'image', fileName: 'cake.png' }, { file: 'def', kind: 'audio', fileName: 'voice.ogg' }] }));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('<audio controls=""'));
  assert.ok(html.includes('/api/media/abc'));
});
