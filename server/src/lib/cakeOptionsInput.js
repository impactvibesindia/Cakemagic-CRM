import { DEFAULT_OPTIONS, FLAVOUR_GROUPS } from './cakeOptions.js';
import { httpError } from './http.js';
import { numberValue, textValue } from './input.js';

// Turns the "Cake options" screen into what is saved, or throws a readable 400.

function names(list, label, more = () => ({})) {
  if (!Array.isArray(list)) throw httpError(400, `${label} must be a list.`);
  if (list.length > 60) throw httpError(400, `${label}: 60 is the most you can have.`);
  const seen = new Set();
  return list.map((o) => {
    const name = textValue(o?.name) || '';
    if (!name) throw httpError(400, `${label}: every line needs a name.`);
    if (name.length > 40) throw httpError(400, `“${name.slice(0, 40)}…” is too long. Use up to 40 letters.`);
    if (seen.has(name.toLowerCase())) throw httpError(400, `${name} is in the list twice.`);
    seen.add(name.toLowerCase());
    return { name, on: o.on !== false, extra: numberValue(o.extra, `Extra for ${name}`, { max: 100000 }) ?? 0, ...(o.custom ? { custom: true } : {}), ...more(o) };
  });
}

// Weights and shapes are fixed lists: they can be switched off, not added.
const fixed = (key, id, list, more) =>
  DEFAULT_OPTIONS[key].map((d) => {
    const sent = (Array.isArray(list) ? list : []).find((o) => o?.[id] === d[id]);
    return { ...d, on: sent?.on !== false, ...more?.(d, sent) };
  });

export function cleanOptions(input) {
  if (!input || typeof input !== 'object') throw httpError(400, 'The cake options could not be read.');
  const out = {
    flavours: names(input.flavours, 'Flavours', (o) => ({ group: FLAVOUR_GROUPS.includes(o.group) ? o.group : FLAVOUR_GROUPS[0] })),
    types: names(input.types, 'Cake types'),
    categories: names(input.categories, 'Cake categories'),
    weights: fixed('weights', 'kg', input.weights),
    above: input.above !== false,
    shapes: fixed('shapes', 'key', input.shapes, (d, sent) => ({ extra: numberValue(sent?.extra, `Extra for ${d.name}`, { max: 100000 }) ?? 0 })),
    singlePriceKg: numberValue(input.singlePriceKg, 'Weight of cakes with one price', { min: 0.1, max: 100 }) ?? DEFAULT_OPTIONS.singlePriceKg,
  };
  return out;
}
