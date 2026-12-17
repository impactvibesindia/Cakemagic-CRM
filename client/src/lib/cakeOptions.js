// What a customer chooses for a cake (flavour, cake type, category, weight, shape) and what the cake
// costs at each weight. The shop shows prices with it and the CRM checks and prices every order with it.
//
// The same file sits in three places. Keep them identical (a server test checks this):
//   Sales-CRM/server/src/lib · Sales-CRM/client/src/lib · Website/src/lib

const option = (name, more) => ({ name, on: true, extra: 0, ...more });
const group = (name, names) => names.map((n) => option(n, { group: name }));

export const FLAVOUR_GROUPS = ['Regular', 'Premium'];

// The bakery's lists. An admin switches options off, adds more and sets extra prices in the CRM
// (Website > Cake options). `extra` is money per kg, on top of the cake's own price.
export const DEFAULT_OPTIONS = {
  flavours: [
    ...group('Regular', ['Vanilla', 'Chocolate', 'Butterscotch', 'Black Forest', 'White Forest', 'Pineapple', 'Strawberry', 'Blueberry', 'Mango', 'Coffee']),
    ...group('Premium', ['Chocolate Truffle', 'Belgian Chocolate', 'Red Velvet', 'Chocolate Hazelnut', 'Rasmalai', 'Lotus Biscoff', 'Oreo', 'Tiramisu', 'Fresh Fruit', 'Caramel']),
  ],
  types: ['Fresh Cream Cake', 'Buttercream Cake', 'Fondant Cake', 'Semi-Fondant Cake', 'Chocolate Ganache Cake'].map((n) => option(n)),
  categories: ['Regular Cakes', 'Customised Cakes', 'Designer Cakes', 'Theme Cakes', 'Photo Cakes', 'Bento Cakes', 'Pinata Cakes', 'Pull-Me-Up Cakes', 'Cheesecakes', 'Tier Cakes'].map((n) => option(n)),
  weights: [0.5, 1, 1.5, 2, 2.5, 3, 4, 5].map((kg) => ({ kg, on: true })),
  // "5 kg & above": the customer says how many kg.
  above: true,
  shapes: [
    option('Round', { key: 'round' }),
    option('Square', { key: 'square' }),
    option('Rectangle', { key: 'rectangle' }),
    option('Heart', { key: 'heart' }),
    option('Number', { key: 'number' }),
    option('Alphabet', { key: 'alphabet' }),
    option('Custom Shape', { key: 'custom' }),
  ],
  // What a cake with one price and no weight on the menu weighs at that price.
  singlePriceKg: 0.5,
};

export const ABOVE_KG = 5;
export const MAX_KG = 25;

// Shapes that need one more answer before the cake can be made.
export const SHAPE_DETAILS = {
  number: { label: 'Which number?', placeholder: 'For example 5 or 25', max: 6 },
  alphabet: { label: 'Which letter or letters?', placeholder: 'For example A or RK', max: 12 },
  custom: { label: 'What shape?', placeholder: 'For example a guitar, a car or a star', max: 80 },
};

// What to ask about the design. Plain cakes need no design; new categories get the general question.
const PLAIN = ['Regular Cakes', 'Bento Cakes', 'Cheesecakes'];
const DESIGN_HINTS = {
  'Theme Cakes': 'Which theme? For example jungle, cricket or princess',
  'Photo Cakes': 'Paste a link to the photo, or say what is in it',
  'Pinata Cakes': 'What should be inside? For example chocolates and gems',
  'Pull-Me-Up Cakes': 'Colours, and what should pour down the cake',
  'Tier Cakes': 'How many tiers, and the colours you like',
};
export const designHint = (category) => (!category || PLAIN.includes(category) ? '' : DESIGN_HINTS[category] || 'Colours, names, decorations, or a link to a picture you like');

const round = (n) => Math.round((Number(n) || 0) * 100) / 100;
const lower = (v) => String(v || '').toLowerCase();

export const kgLabel = (kg) => (kg < 1 ? `${round(kg * 1000)} g` : `${round(kg)} kg`);

/** The saved lists, filled up with the defaults for anything the bakery has not changed. */
export function readOptions(saved) {
  const s = saved || {};
  const list = (key) => (Array.isArray(s[key]) && s[key].length ? s[key] : DEFAULT_OPTIONS[key]).map((o) => ({ ...o, on: o.on !== false, extra: Number(o.extra) || 0 }));
  const known = (key, id) => DEFAULT_OPTIONS[key].map((d) => ({ ...d, ...(s[key] || []).find((o) => o[id] === d[id]) }));
  return {
    flavours: list('flavours'),
    types: list('types'),
    categories: list('categories'),
    weights: known('weights', 'kg'),
    above: s.above !== false,
    shapes: known('shapes', 'key'),
    singlePriceKg: Number(s.singlePriceKg) || DEFAULT_OPTIONS.singlePriceKg,
  };
}

/** Only what the shop needs: the options that are switched on. */
export function shopOptions(options) {
  const live = (list) => list.filter((o) => o.on).map(({ on, custom, ...rest }) => rest);
  return { flavours: live(options.flavours), types: live(options.types), categories: live(options.categories), shapes: live(options.shapes) };
}

// Small sweets are bought as they are. Everything else on the menu is a cake, unless the product says otherwise.
const SWEETS = /dessert|pastr|cupcake|jar|brownie|cookie/;
export const asksOptions = (product) => product.askOptions ?? (product.unit !== 'box' && !SWEETS.test(lower(product.category)));

// Flavours sold only as a cake of their own.
const OWN_CAKES = ['Almond', 'Black Current', 'Mixed Berry'];

/** "Butterscotch" for the Butterscotch cake: a cake named after a flavour comes in that flavour. */
export function ownFlavour(product, options) {
  const words = ` ${lower(product.name).replace(/belgium/g, 'belgian').replace(/[^a-z0-9]+/g, ' ').trim()} `;
  return [...options.flavours.map((f) => f.name), ...DEFAULT_OPTIONS.flavours.map((f) => f.name), ...OWN_CAKES]
    .filter((name) => words.includes(` ${lower(name)} `))
    .sort((a, b) => b.length - a.length)[0];
}

// "Pinata Cakes" for a Half Pinata Cake, "Designer Cakes" for the designer cakes on the menu.
function guessCategory(product, options) {
  const plain = (v) => lower(v).replace(/[^a-z0-9]+/g, ' ');
  const live = options.categories.filter((c) => c.on).map((c) => c.name);
  const match = (text) => live.find((c) => c !== 'Regular Cakes' && plain(text).includes(plain(c).replace(/ cakes$|s$/, '')));
  return match(product.name) || match(product.category) || live[0] || '';
}

/**
 * What to ask for this cake, or null when it is sold as it is.
 * `sizes` are the prices on the menu; other weights are worked out from them.
 */
export function cakeInfo(product, options) {
  if (!asksOptions(product)) return null;
  const variants = product.variants || [];
  const kgs = variants.map((v) => Number(v.weightKg) || 0);
  // Varieties that are not told apart by weight ("Small", "With fruit") are still picked by name.
  const byWeight = !variants.length || (kgs.every((kg) => kg > 0) && new Set(kgs).size === kgs.length);

  let sizes = [];
  let start = 0;
  let menu = [];
  if (variants.length) {
    sizes = variants.map((v, i) => ({ kg: kgs[i], price: v.price, mrp: v.mrp > v.price ? v.mrp : null, label: v.label })).sort((a, b) => a.kg - b.kg);
    menu = sizes.map((s) => s.kg);
    start = menu[0];
  } else if (product.unit === 'kg') {
    start = Math.max(0.5, Number(product.minWeightKg) || 0.5);
    sizes = [{ kg: 1, price: product.price, mrp: null }];
    menu = [start];
  } else {
    start = Number(product.priceWeightKg) || options.singlePriceKg;
    sizes = [{ kg: start, price: product.price, mrp: product.mrp > product.price ? product.mrp : null }];
    menu = [start];
  }
  const listed = options.weights.filter((w) => w.on && w.kg >= start).map((w) => w.kg);
  const own = ownFlavour(product, options);
  const extra = product.egglessExtra || 0;

  return {
    sizes: byWeight ? sizes : [],
    weights: byWeight ? [...new Set([...menu, ...listed])].sort((a, b) => a - b) : [],
    above: byWeight && options.above,
    // The eggless extra of a cake with one price is for that cake, so it grows with the weight too.
    egglessPerKg: product.egglessOnly || !extra ? 0 : product.unit === 'kg' ? extra : round(extra / (sizes[0].kg || 1)),
    // Empty = the full list. One flavour = the cake's own, nothing to pick.
    flavours: product.flavours?.length ? product.flavours : own ? [own] : [],
    category: guessCategory(product, options),
  };
}

/** The flavours to offer for this cake, with their group and extra price. */
export function flavoursFor(cake, lists) {
  if (!cake.flavours.length) return lists.flavours;
  // A cake's own flavour is already in its price.
  if (cake.flavours.length === 1) return [{ name: cake.flavours[0], extra: 0 }];
  return cake.flavours.map((name) => ({ name, extra: lists.flavours.find((f) => f.name === name)?.extra || 0 }));
}

/** Money per kg on top of the cake's own price, for what was picked. */
export function extraPerKg(cake, lists, c) {
  const of = (list, key, value) => (value ? list.find((o) => o[key] === value)?.extra || 0 : 0);
  return round(
    of(flavoursFor(cake, lists), 'name', c.flavour) + of(lists.types, 'name', c.cakeType) + of(lists.categories, 'name', c.cakeCategory) + of(lists.shapes, 'key', c.shape)
  );
}

export const sizeAt = (cake, kg) => cake.sizes.find((s) => s.kg === kg);

/** A menu size costs its menu price. Any other weight costs the per-kg rate of the nearest size below it. */
export function weightPrice(cake, kg) {
  const exact = sizeAt(cake, kg);
  if (exact) return exact.price;
  const size = cake.sizes.filter((s) => s.kg < kg).pop() || cake.sizes[0];
  return Math.round((size.price / size.kg) * kg);
}

/** Price of one cake of this weight with these choices. */
export function cakePrice(cake, lists, c) {
  const kg = Number(c.weightKg);
  // Extras come out in whole rupees, also for half kilos.
  return round(weightPrice(cake, kg) + Math.round((extraPerKg(cake, lists, c) + (c.eggless ? cake.egglessPerKg : 0)) * kg));
}

export const weightAllowed = (cake, kg) => cake.weights.includes(kg) || Boolean(cake.above && kg > ABOVE_KG && kg >= cake.weights[0] && kg <= MAX_KG && Number.isInteger(kg * 2));

/** Keeps only choices that are on the lists. `wrong(message)` is called for one that is not. */
export function checkChoices(product, cake, lists, item, wrong) {
  const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || undefined;
  const pick = (list, value, what, key = 'name') => {
    const name = text(value, 60);
    if (!name) return undefined;
    if (!list.some((o) => o[key] === name)) wrong(`That ${what} is not available for ${product.name} any more. Please pick another one.`);
    return name;
  };
  const flavours = flavoursFor(cake, lists);
  const shape = pick(lists.shapes, item.shape, 'shape', 'key');
  const ask = SHAPE_DETAILS[shape];
  const shapeNote = ask ? text(item.shapeNote, ask.max) : undefined;
  if (ask && !shapeNote) wrong(`${product.name}: ${ask.label}`);
  return {
    flavour: pick(flavours, item.flavour, 'flavour') || (flavours.length === 1 ? flavours[0].name : undefined),
    cakeType: pick(lists.types, item.cakeType, 'cake type'),
    cakeCategory: pick(lists.categories, item.cakeCategory, 'cake category'),
    shape,
    shapeNote,
    designNote: text(item.designNote, 200),
  };
}
