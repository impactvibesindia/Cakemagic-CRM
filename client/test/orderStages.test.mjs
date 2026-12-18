import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite, ProductionPanel, AppContext;
before(async () => {
  vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' });
  ProductionPanel = (await vite.ssrLoadModule('/src/features/orders/OrderWork.jsx')).ProductionPanel;
  AppContext = (await vite.ssrLoadModule('/src/lib/appContext.js')).AppContext;
});
after(async () => { await vite?.close(); });
const order = { _id: 'order-test', status: 'preparing', stage: 'in_preparation', fulfilment: 'delivery', chef: { _id: 'rakesh', name: 'Rakesh' }, milestones: {} };
function render(props = {}, user = { _id: 'rakesh', role: 'staff', jobs: ['sales'] }) {
  return renderToStaticMarkup(createElement(AppContext.Provider, { value: { user, team: [], money: String, toast() {}, refresh() {} } },
    createElement(ProductionPanel, { order, balance: 1200, orderActions: ['start_decoration', 'send_quality'], previousStages: [], ...props })));
}

test('assigned Chef action permissions show the actual buttons even with a different Team job', () => {
  const html = render();
  assert.ok(html.includes('Start decoration'));
  assert.ok(html.includes('Send to quality check'));
  assert.ok(!html.includes('Previous stage'));
  assert.ok(!html.includes('Approve the cake'));
});
test('Admin has a previous-stage button and earlier kitchen steps can be selected', () => {
  const html = render({ previousStages: [{ key: 'confirmed', label: 'Confirmed' }, { key: 'chef_assigned', label: 'Chef assigned' }], onReturnStage() {} }, { role: 'admin', jobs: [] });
  assert.ok(html.includes('Previous stage'));
  assert.ok(html.includes('Return to Chef assigned'));
  assert.ok(html.includes('stage-return-link'));
});
test('work that needs quality approval says who handles it rather than silently losing every button', () => {
  const html = render({ order: { ...order, stage: 'quality_check' }, orderActions: [] });
  assert.ok(html.includes('Waiting for quality approval'));
  assert.ok(!html.includes('Approve the cake'));
});
