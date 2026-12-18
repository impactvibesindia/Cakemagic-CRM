import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite, Overview, AppContext, params;
before(async () => {
  vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' });
  Overview = (await vite.ssrLoadModule('/src/features/orders/OrderOverview.jsx')).default;
  AppContext = (await vite.ssrLoadModule('/src/lib/appContext.js')).AppContext;
  params = (await vite.ssrLoadModule('/src/lib/orderOverview.js')).orderListParams;
});
after(async () => { await vite?.close(); });

const summary = { orders: 10, placed: 4, accepted: 2, preparing: 2, ready: 1, pending: 9, completed: 1, delivered: 0, pickedUp: 1, cancelled: 0, overdue: 2, paymentPending: 9, unpaid: 8, partial: 1, orderValue: 17000, collected: 1200, balance: 15800 };
function render(props = {}) {
  return renderToStaticMarkup(createElement(AppContext.Provider, { value: { money: (n) => `INR ${n}`, refresh() {} } },
    createElement(Overview, { data: { summary }, loading: false, error: null, filtered: false, listView: true, filters: { status: '', payment: '' }, onChoose() {}, onClear() {}, ...props })));
}

test('overview shows real counts and balances, with all four useful order shortcuts', () => {
  const html = render();
  for (const text of ['Total orders', '>10</strong>', 'Pending fulfilment', '>9</strong>', 'Delivered / picked up', '>1</strong>', '0 delivered', '1 picked up', 'INR 15800', 'INR 17000', 'INR 1200', '8 unpaid', '1 part-paid', '2 overdue']) assert.ok(html.includes(text), text);
  assert.equal((html.match(/class="order-metric order-metric-/g) || []).length, 4);
  assert.ok(html.includes('All orders'));
  assert.ok(html.includes('Cancelled orders are excluded'));
});

test('a changed or failed request never displays the previous filter counts as current', () => {
  const loading = render({ loading: true });
  assert.ok(loading.includes('Updating'));
  assert.ok(!loading.includes('15800'));
  assert.ok(!loading.includes('>10</strong>'));
  const error = render({ error: new Error('Server offline') });
  assert.ok(error.includes('Order overview could not load'));
  assert.ok(error.includes('Try again'));
  assert.ok(!error.includes('15800'));
});

test('the list and overview send the same combined filters and include the entire end day', () => {
  const query = params('Bhavesh', { status: 'delivered', payment: 'pending', from: '2026-12-02', to: '2026-12-03' });
  assert.equal(query.q, 'Bhavesh');
  assert.equal(query.status, 'delivered');
  assert.equal(query.payment, 'pending');
  assert.equal(+new Date(query.from), +new Date('2026-12-02T00:00'));
  assert.equal(+new Date(query.to), +new Date('2026-12-04T00:00'));
  assert.equal(params('', { status: '', payment: '', from: '', to: '' }).from, '');
});
