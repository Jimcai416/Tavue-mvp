// Only repair a split caption when the complete printed names agree. Target
// translations can omit a filling, preparation or size, so never compare them.
const french = new Map(Object.entries({
  ravioles:'ravioli', farcies:'stuffed', farcis:'stuffed', epinards:'spinach',
  cremeuse:'creamy', cremeux:'creamy', frais:'fresh', fraiche:'fresh', fraiches:'fresh',
  saumon:'salmon', fume:'smoked', fumee:'smoked', aneth:'dill',
  bolognaise:'bolognese', maison:'homemade', mijotee:'slowcooked',
  recette:'recipe', italienne:'italian', authentique:'authentic',
  poulet:'chicken', boeuf:'beef', hache:'ground', oignons:'onions',
  caramelises:'caramelized', tomate:'tomato', tomates:'tomatoes',
  jambon:'ham', dinde:'turkey', oeuf:'egg', fromage:'cheese',
  concombre:'cucumber', avocat:'avocado', thon:'tuna', salade:'lettuce',
  chocolat:'chocolate', noir:'dark', vanille:'vanilla', citron:'lemon',
  beurre:'butter', ail:'garlic', grille:'grilled', grillee:'grilled',
}));
function terms(name, fr) {
  const text = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/œ/g,'oe').replace(/slow[- ]cooked/g,'slowcooked');
  if (/[^a-z ,&’'\-]/.test(text)) return [];
  const skip = fr ? /^(?:a|la|le|les|au|aux|de|du|des|d|et|avec)$/ : /^(?:and|with|of|the)$/;
  return text.replace(/\bparfum d['’]/g, ' ').split(/[ ,&’'\-]+/).filter(w => w && !skip.test(w));
}
function sameNames(first, second) {
  const fr = terms(first, true);
  if (new Set(fr.filter(word => french.has(word))).size < 2) return false;
  const en = terms(second, false);
  return fr.length === en.length && fr.map(word => french.get(word) ?? word).sort().join(' ') === en.sort().join(' ');
}

export function isBilingualCaption(parent, row) {
  if (!parent?.price || row?.price || !parent.original_name || !row?.original_name ||
      parent.original_category !== row.original_category || parent.category !== row.category ||
      row.menu_addons?.length || row.printed_note || row.printed_note_translated) return false;
  // Never discard independent safety clues, custom options or literal markers.
  for (const field of ['menu_allergens','dietary_evidence','printed_markers','flags']) {
    if (row[field]?.some(value => !parent[field]?.includes(value))) return false;
  }
  return sameNames(parent.original_name, row.original_name) || sameNames(row.original_name, parent.original_name);
}

// A view over the original objects. Saved language and photo arrays still
// address the original scan indices, including on older installations.
/** @template T @param {T[]} dishes @returns {T[]} */
export function orderableDishes(dishes) {
  return dishes.filter((dish, i) => !isBilingualCaption(dishes[i-1], dish));
}
