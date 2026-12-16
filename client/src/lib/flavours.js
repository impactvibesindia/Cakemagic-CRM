// Accent colour for a cake from its flavour name, used to tint cake thumbnails.
const LOOKS = [
  [/black\s*forest|oreo|cookie/, '#3f2a24'],
  [/white\s*forest|coconut|vanilla|plain/, '#a8875c'],
  [/red\s*velvet|straw|rose|lychee|litchi|fruit/, '#b4233f'],
  [/coffee|mocha|tiramisu|cappuccino|truffle|chocolate|choco|nutella|ferrero|brownie|ganache|kitkat/, '#5a3324'],
  [/blue\s*berr/, '#4c4fb8'],
  [/mango|pine\s*apple|lemon|lime|citrus/, '#c27c0e'],
  [/butter\s*scotch|caramel|toffee|rasmalai|kesar|saffron|rabri|gulab|cheese/, '#a8641e'],
  [/pista|pistachio|matcha/, '#5f8a35'],
];

export function flavourLook(flavour) {
  const text = String(flavour || '').toLowerCase();
  for (const [pattern, drip] of LOOKS) if (pattern.test(text)) return { drip };
  return { drip: '#8a1c3f' };
}
