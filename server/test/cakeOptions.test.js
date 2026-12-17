// What customers pick for a cake, and what it costs. No database needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { asksOptions, cakeInfo, cakePrice, flavoursFor, readOptions, shopOptions, weightAllowed } from '../src/lib/cakeOptions.js';
import { cleanOptions } from '../src/lib/cakeOptionsInput.js';
import { lineName, publicOrder, readLine } from '../src/lib/storefront.js';

const options = readOptions();
const lists = shopOptions(options);
const wedding = { name: 'Wedding Cake', category: 'special-cakes', unit: 'kg', price: 3500, egglessAvailable: true, flavours: [], variants: [{ _id: 'w4', label: '4 kg', weightKg: 4, price: 3500 }] };
const vanilla = { name: 'Vanilla Cakes', category: 'classic-cakes', unit: 'piece', price: 350, egglessAvailable: true, flavours: [], variants: [] };
const lava = { name: 'Chocolate Lava Cake', category: 'desserts', unit: 'piece', price: 60, egglessAvailable: true, flavours: [], variants: [] };
const design = { name: 'Design1', category: 'designer-cakes', unit: 'kg', price: 300, egglessAvailable: true, flavours: [], variants: [{ _id: 'a', label: '250 g', weightKg: 0.25, price: 300 }, { _id: 'b', label: '1.5 kg', weightKg: 1.5, price: 1650 }] };
const read = (product, item, o = options) => readLine(product, item, o, shopOptions(o));
const all = { flavour: 'Chocolate Truffle', cakeType: 'Fondant Cake', cakeCategory: 'Theme Cakes', shape: 'number', shapeNote: ' 25 ', designNote: 'Jungle', weightKg: 5, eggless: true };

test('the shop and the CRM screens use the same file as the server', () => {
  const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const mine = read('../src/lib/cakeOptions.js');
  assert.equal(read('../../client/src/lib/cakeOptions.js'), mine);
  const shop = new URL('../../../Website/src/lib/cakeOptions.js', import.meta.url);
  if (fs.existsSync(shop)) assert.equal(read(shop), mine);
});

test('the lists are the ones the bakery gave', () => {
  assert.deepEqual(['Regular', 'Premium'].map((g) => lists.flavours.filter((f) => f.group === g).length), [10, 10]);
  assert.deepEqual([lists.types.length, lists.categories.length, options.weights.length, options.above, lists.shapes.length], [5, 10, 8, true, 7]);
});

test('menu sizes keep their price and other weights follow the nearest smaller size', () => {
  const price = (p, kg) => cakePrice(cakeInfo(p, options), lists, { weightKg: kg });
  assert.deepEqual(cakeInfo(wedding, options).weights, [4, 5]);
  assert.deepEqual([price(wedding, 4), price(wedding, 5), price(wedding, 8)], [3500, 4375, 7000]);
  assert.deepEqual(cakeInfo(design, options).weights, [0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5]);
  assert.deepEqual([price(design, 0.25), price(design, 1), price(design, 1.5), price(design, 3)], [300, 1200, 1650, 3300]);
  assert.deepEqual([price(vanilla, 0.5), price(vanilla, 1)], [350, 700]);
  assert.equal(cakePrice(cakeInfo({ ...vanilla, priceWeightKg: 1 }, options), lists, { weightKg: 2 }), 700);
  const perKg = { ...vanilla, unit: 'kg', price: 900, minWeightKg: 1 };
  assert.deepEqual([cakeInfo(perKg, options).weights[0], price(perKg, 1), price(perKg, 2.5)], [1, 900, 2250]);
});

test('weights above 5 kg go up in half kilos to 25', () => {
  const cake = cakeInfo(wedding, options);
  assert.deepEqual([5.5, 6, 25].map((kg) => weightAllowed(cake, kg)), [true, true, true]);
  assert.deepEqual([1, 5.2, 25.5, 0, -1, NaN].map((kg) => weightAllowed(cake, kg)), [false, false, false, false, false, false]);
});

test('a cake named after a flavour is sold in it, others offer the full list', () => {
  const offered = (p) => flavoursFor(cakeInfo(p, options), lists).map((f) => f.name);
  assert.deepEqual(offered(vanilla), ['Vanilla']);
  assert.deepEqual(offered({ ...vanilla, name: 'Belgium Chocolate' }), ['Belgian Chocolate']);
  assert.deepEqual(offered({ ...vanilla, name: 'Almond Cake' }), ['Almond']);
  assert.equal(offered(wedding).length, 20);
  assert.deepEqual(offered({ ...vanilla, flavours: ['Vanilla', 'Mango'] }), ['Vanilla', 'Mango']);
  assert.throws(() => read(vanilla, { weightKg: 1, flavour: 'Red Velvet' }), /flavour is not available/);
});

test('small sweets are not asked about, unless the product says so', () => {
  assert.equal(asksOptions(lava), false);
  assert.equal(cakeInfo(lava, options), null);
  assert.equal(asksOptions({ ...lava, askOptions: true }), true);
  assert.equal(asksOptions({ ...vanilla, askOptions: false }), false);
  assert.deepEqual(read(lava, { eggless: true }), { eggless: true, flavour: undefined, unitPrice: 60, label: '' });
});

test('every choice is kept on the order and read back by the customer', () => {
  const line = read(wedding, all);
  assert.deepEqual({ ...line }, { eggless: true, flavour: 'Chocolate Truffle', cakeType: 'Fondant Cake', cakeCategory: 'Theme Cakes', shape: 'number', shapeNote: '25', designNote: 'Jungle', unitPrice: 4375, label: '5 kg', weightKg: 5 });
  assert.equal(lineName(wedding.name, line.label, line.weightKg), 'Wedding Cake');
  const [item] = publicOrder({ items: [{ ...line, notes: 'Staff only', name: 'Wedding Cake', quantity: 1 }] }).items;
  assert.ok(!JSON.stringify(item).includes('Staff only'), 'kitchen notes stay in the bakery');
  assert.deepEqual([item.flavour, item.weightKg, item.cakeType, item.cakeCategory, item.shape, item.designNote], ['Chocolate Truffle', 5, 'Fondant Cake', 'Theme Cakes', 'Number (25)', 'Jungle']);
});

test('choices that are not on offer are refused in plain words', () => {
  assert.throws(() => read(wedding, { ...all, flavour: 'Garlic' }), /flavour is not available for Wedding Cake/);
  assert.throws(() => read(wedding, { ...all, shape: 'tiered' }), /shape is not available/);
  assert.throws(() => read(wedding, { ...all, shapeNote: ' ' }), /Which number/);
  assert.throws(() => read(wedding, { ...all, weightKg: 1 }), /not made in 1 kg/);
  assert.throws(() => read(wedding, { ...all, weightKg: 40 }), /please call us/);
  assert.throws(() => read({ ...wedding, egglessAvailable: false }, all), /not made eggless/);
});

test('carts and links from before the choices still work', () => {
  assert.deepEqual([read(wedding, { variantId: 'w4' }).unitPrice, read(wedding, { variantId: 'w4' }).weightKg], [3500, 4]);
  assert.equal(read(vanilla, {}).unitPrice, 350);
  const [old] = publicOrder({ items: [{ name: 'Cake', quantity: 1, unitPrice: 5, eggless: false, shape: 'round' }] }).items;
  assert.equal(old.shape, '');
});

test('extra prices are added for each kg', () => {
  const body = readOptions();
  body.flavours.find((f) => f.name === 'Chocolate Truffle').extra = 100;
  body.types.find((t) => t.name === 'Fondant Cake').extra = '50';
  body.shapes.find((s) => s.key === 'number').extra = 10;
  body.flavours.find((f) => f.name === 'Mango').on = false;
  body.flavours.push({ name: ' Pista ', group: 'Premium', extra: '', custom: true });
  const saved = readOptions(JSON.parse(JSON.stringify(cleanOptions(body))));
  assert.equal(read(wedding, all, saved).unitPrice, 4375 + 160 * 5);
  assert.equal(read({ ...wedding, egglessExtra: 20 }, all, saved).unitPrice, 4375 + 180 * 5);
  assert.equal(read(wedding, { ...all, weightKg: 6.5, flavour: 'Oreo', cakeType: 'Fondant Cake', shape: 'round', eggless: false }, saved).unitPrice, 5688 + 325);
  assert.equal(read(design, { weightKg: 0.25, cakeType: 'Fondant Cake' }, saved).unitPrice, 313);
  assert.throws(() => read(wedding, { ...all, flavour: 'Mango' }, saved), /not available/);
  assert.equal(read(wedding, { ...all, flavour: 'Pista' }, saved).flavour, 'Pista');
  // The Mango cake is still sold in mango when mango is off the list, at no extra.
  assert.equal(read({ ...vanilla, name: 'Mango Cake' }, { weightKg: 1 }, saved).flavour, 'Mango');
});

test('the Cake options screen is checked before it is saved', () => {
  const bad = (change, message) => {
    const body = readOptions();
    change(body);
    assert.throws(() => cleanOptions(body), message);
  };
  bad((b) => b.flavours.push({ name: 'vanilla' }), /in the list twice/);
  bad((b) => b.types.push({ name: '' }), /needs a name/);
  bad((b) => (b.types[0].extra = -5), /Extra for Fresh Cream Cake/);
  bad((b) => (b.singlePriceKg = 0), /Weight of cakes with one price/);
  assert.throws(() => cleanOptions('x'), /could not be read/);
});
