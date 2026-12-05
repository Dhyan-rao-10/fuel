// Builds app/public/data/foods.json from two open datasets:
//   1. Indian Nutrient Databank (INDB.xlsx) - 1,014 Indian recipes, per 100 g + serving size
//      https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-
//   2. USDA FoodData Central SR Legacy (CSV folder) - generic foods (eggs, chicken, milk...)
//      https://fdc.nal.usda.gov/download-datasets
//
// Usage: node scripts/build-foods.mjs <path/to/INDB.xlsx> <path/to/sr_legacy_csv_folder>
//
// Output format (compact, to keep the offline bundle small):
// { v, nutrients: [keys], foods: [[id, name, source, per100[], portions[[label, grams]], category, aliases?]] }
// aliases: everyday names for staples (see ALIASES), searched and ranked by the app.

import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [indbPath, usdaDir] = process.argv.slice(2);
if (!indbPath || !usdaDir) {
  console.error('Usage: node scripts/build-foods.mjs <INDB.xlsx> <sr_legacy_csv_folder>');
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFile = path.join(root, 'app', 'public', 'data', 'foods.json');

// Order matters: must match NUTRIENT_KEYS in app/src/lib/nutrients.ts
const NUTRIENTS = [
  'kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'cholesterol',
  'sodium', 'potassium', 'calcium', 'iron', 'magnesium', 'zinc', 'phosphorus',
  'vitA', 'vitC', 'vitD', 'vitE', 'vitK', 'vitB1', 'vitB2', 'vitB3', 'vitB6', 'vitB12', 'folate',
];

const round = (n) => {
  if (n == null || Number.isNaN(n)) return null;
  const a = Math.abs(n);
  const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3;
  return Number(n.toFixed(d));
};

// ---------- INDB ----------
// column name in INDB -> [our key, multiplier]
const INDB_MAP = {
  energy_kcal: ['kcal', 1], protein_g: ['protein', 1], carb_g: ['carbs', 1], fat_g: ['fat', 1],
  fibre_g: ['fiber', 1], freesugar_g: ['sugar', 1], sfa_mg: ['satFat', 0.001],
  cholesterol_mg: ['cholesterol', 1], sodium_mg: ['sodium', 1], potassium_mg: ['potassium', 1],
  calcium_mg: ['calcium', 1], iron_mg: ['iron', 1], magnesium_mg: ['magnesium', 1],
  zinc_mg: ['zinc', 1], phosphorus_mg: ['phosphorus', 1], vita_ug: ['vitA', 1],
  vitc_mg: ['vitC', 1], vite_mg: ['vitE', 1], vitk1_ug: ['vitK', 1], vitb1_mg: ['vitB1', 1],
  vitb2_mg: ['vitB2', 1], vitb3_mg: ['vitB3', 1], vitb6_mg: ['vitB6', 1], folate_ug: ['folate', 1],
};

async function loadIndb() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(indbPath);
  const ws = wb.worksheets[0];
  const header = ws.getRow(1).values; // 1-indexed
  const col = Object.fromEntries(header.map((h, i) => [h, i]).filter(([h]) => h));
  const foods = [];
  const units = new Map();
  for (let r = 2; r <= ws.rowCount; r++) {
    const v = ws.getRow(r).values;
    const id = v[col.food_code];
    const name = String(v[col.food_name] ?? '').trim();
    if (!id || !name) continue;
    const num = (k) => {
      const x = v[col[k]];
      return typeof x === 'number' ? x : x == null || x === '' ? null : Number(x);
    };
    const per100 = NUTRIENTS.map(() => null);
    for (const [src, [key, mult]] of Object.entries(INDB_MAP)) {
      const x = num(src);
      if (x != null && !Number.isNaN(x)) per100[NUTRIENTS.indexOf(key)] = round(x * mult);
    }
    // INDB inherits IFCT 2017's vitamin D2 values for cereals and pulses (roti ~7.5 µg/100 g), which
    // would make wheat look like a major vitamin D source. Use D3 (animal foods) only.
    const d3 = num('vitd3_ug');
    if (d3 != null) per100[NUTRIENTS.indexOf('vitD')] = round(d3);

    const portions = [];
    const unit = String(v[col.servings_unit] ?? '').trim();
    const kcal100 = num('energy_kcal');
    const kcalServ = num('unit_serving_energy_kcal');
    if (unit && kcal100 > 0 && kcalServ > 0) {
      const grams = Math.round((kcalServ / kcal100) * 100);
      if (grams > 0 && grams < 2000) portions.push([`1 ${unit}`, grams]);
      units.set(unit, (units.get(unit) ?? 0) + 1);
    }
    if (!plausible(name, per100)) { dropped.push(name); continue; }
    const alias = aliasFor(name);
    foods.push([`indb:${id}`, name, 'indb', per100, portions, 'Indian dish', ...(alias ? [alias] : [])]);
  }
  return { foods, units };
}

// INDB counts all deep-frying oil as eaten (poori ~740 kcal/100 g, real ~300) and some soups have
// macros that don't add up to their calories. Wrong numbers are worse than missing ones, so drop
// those rows; the AI flows still cover them with estimates.
const dropped = [];
const HIGH_FAT_OK = /mayonnaise|dressing|tartare|baghar|tadka|burfi/i;
function plausible(name, per100) {
  const [kcal, p, c, f] = per100;
  if (!(kcal > 0)) return false;
  const fromMacros = 4 * (p ?? 0) + 4 * (c ?? 0) + 9 * (f ?? 0);
  if (Math.abs(fromMacros - kcal) / kcal > 0.25) return false;
  if ((f ?? 0) > 40 && !HIGH_FAT_OK.test(name)) return false;
  return true;
}

// ---------- USDA SR Legacy ----------
const USDA_MAP = {
  1008: 'kcal', 1003: 'protein', 1005: 'carbs', 1004: 'fat', 1079: 'fiber', 2000: 'sugar',
  1258: 'satFat', 1253: 'cholesterol', 1093: 'sodium', 1092: 'potassium', 1087: 'calcium',
  1089: 'iron', 1090: 'magnesium', 1095: 'zinc', 1091: 'phosphorus', 1106: 'vitA', 1162: 'vitC',
  1114: 'vitD', 1109: 'vitE', 1185: 'vitK', 1165: 'vitB1', 1166: 'vitB2', 1167: 'vitB3',
  1175: 'vitB6', 1178: 'vitB12', 1177: 'folate',
};
const EXCLUDED_CATEGORIES = new Set(['3', '24', '26', '27']); // baby, AI/AN, branded, QC

function parseCsvLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function readCsv(file, onRow) {
  const text = fs.readFileSync(path.join(usdaDir, file), 'utf8');
  const lines = text.split(/\r?\n/);
  const header = parseCsvLine(lines[0]);
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const cells = parseCsvLine(lines[i]);
    const row = {};
    header.forEach((h, j) => (row[h] = cells[j]));
    onRow(row);
  }
}

function loadUsda() {
  const categories = new Map();
  readCsv('food_category.csv', (r) => categories.set(r.id, r.description));
  const units = new Map();
  readCsv('measure_unit.csv', (r) => units.set(r.id, r.name));

  const foods = new Map();
  readCsv('food.csv', (r) => {
    if (EXCLUDED_CATEGORIES.has(r.food_category_id)) return;
    foods.set(r.fdc_id, {
      // "(Includes foods for USDA's Food Distribution Program)" is a programme note, not part of the food.
      name: r.description.replace(/\s*\(Includes foods for USDA's Food Distribution Program\)/i, ''),
      category: categories.get(r.food_category_id) ?? '',
      per100: NUTRIENTS.map(() => null),
      portions: [],
    });
  });
  readCsv('food_nutrient.csv', (r) => {
    const f = foods.get(r.fdc_id);
    const key = USDA_MAP[r.nutrient_id];
    if (!f || !key) return;
    f.per100[NUTRIENTS.indexOf(key)] = round(Number(r.amount));
  });
  readCsv('food_portion.csv', (r) => {
    const f = foods.get(r.fdc_id);
    if (!f || f.portions.length >= 8) return;
    const grams = Number(r.gram_weight);
    if (!(grams > 0)) return;
    const unit = r.measure_unit_id === '9999' ? '' : units.get(r.measure_unit_id) ?? '';
    const label = [r.amount, unit, r.portion_description, r.modifier]
      .map((s) => (s ?? '').trim()).filter(Boolean).join(' ');
    if (label) f.portions.push([label, round(grams)]);
  });
  for (const [id, extra] of Object.entries(EXTRA_PORTIONS)) foods.get(id)?.portions.unshift(...extra);
  return [...foods.entries()]
    .filter(([, f]) => f.per100[0] != null)
    .map(([id, f]) => {
      const alias = aliasFor(f.name);
      return [`usda:${id}`, f.name, 'usda', f.per100, f.portions, f.category, ...(alias ? [alias] : [])];
    });
}

/** Extra search words for a staple (empty for most foods). Also records hits for the build report. */
function aliasFor(name) {
  const lower = name.toLowerCase();
  const found = ALIASES.filter(([re]) => re.test(lower));
  for (const [re] of found) aliasHits.set(re, (aliasHits.get(re) ?? []).concat(name));
  return found.map(([, a]) => a).join(' ');
}

// Household portions USDA lacks, shown first. Milk: 1 ml weighs about 1.03 g.
const EXTRA_PORTIONS = {
  '171265': [['1 glass (250 ml)', 258], ['100 ml', 103]], // whole milk
  '171267': [['1 glass (250 ml)', 258], ['100 ml', 103]], // 2% milk
  '174266': [['1 tbsp', 16]], // peanut butter, smooth
};

// Everyday names for staples, so "toor dal", "curd", "roti" or "chaas" find the plain version
// first. The app also ranks aliased foods higher, so keep this list to true staples.
const aliasHits = new Map();
const ALIASES = [
  // INDB
  [/^chapati\/roti$/, 'roti chapati phulka'],
  [/^boiled rice \(uble chawal\)$/, 'plain rice white rice steamed rice chawal'],
  [/^plain parantha\/paratha$/, 'paratha parantha'],
  [/^cumin pulao/, 'jeera rice'],
  [/^vegetable biryani/, 'veg biryani'],
  [/^plain omelette/, 'omelette omelet'],
  [/^plain khitchdi/, 'khichdi'],
  // USDA
  [/^pigeon peas \(red gram\), mature seeds/, 'toor dal arhar tuvar'],
  [/^chickpeas \(garbanzo beans, bengal gram\), mature seeds/, 'chana chole kabuli'],
  [/^mung beans, mature seeds/, 'moong dal mung'],
  [/^mungo beans, mature seeds/, 'urad dal'],
  [/^lentils, (raw|mature seeds)/, 'masoor dal'],
  [/^beans, kidney, (all types|red), mature seeds/, 'rajma'],
  [/^cowpeas, common \(blackeyes, crowder, southern\), mature seeds/, 'lobia chawli'],
  [/^mothbeans, mature seeds/, 'moth matki'],
  [/^yogurt, plain, whole milk/, 'curd dahi'],
  [/^yogurt, plain, low fat/, 'curd dahi low fat'],
  [/^milk, whole, 3\.25% milkfat, with added vitamin d/, 'doodh full cream milk'],
  [/^milk, reduced fat, fluid, 2% milkfat, with added vitamin a and vitamin d$/, 'toned milk doodh'],
  [/^milk, buttermilk, fluid, cultured, lowfat/, 'chaas chhach'],
  [/^butter oil, anhydrous/, 'ghee'],
  [/^rice, white, long-grain, regular, enriched, cooked/, 'chawal plain rice boiled'],
  [/^rice, brown, long-grain, cooked/, 'brown rice chawal'],
  [/^wheat flour, whole-grain/, 'atta'],
  [/^semolina, enriched/, 'suji rava sooji'],
  [/^peanuts, all types, (raw|dry-roasted)/, 'moongphali mungfali groundnut'],
  [/^spinach, (raw|cooked)/, 'palak'],
  [/^okra, (raw|cooked)/, 'bhindi'],
  [/^eggplant, (raw|cooked)/, 'baingan brinjal'],
  [/^cauliflower, (raw|cooked)/, 'gobi phool gobhi'],
  [/^potatoes, boiled, cooked without skin/, 'aloo'],
  [/^peas, green, (raw|cooked)/, 'matar'],
  [/^gourd, white-flowered \(calabash\)/, 'lauki ghiya bottle gourd'],
  [/^balsam-pear \(bitter gourd\)/, 'karela'],
  [/^tomatoes, red, ripe, raw/, 'tamatar'],
  [/^onions, raw/, 'pyaz pyaaz'],
  [/^bananas, raw/, 'kela'],
  [/^mangos, raw/, 'aam'],
  [/^guavas, common, raw/, 'amrood'],
  [/^papayas, raw/, 'papita'],
  [/^apples, raw, with skin/, 'seb'],
  [/^egg, whole, cooked, hard-boiled/, 'boiled egg anda'],
  [/^egg, whole, cooked, fried/, 'fried egg anda'],
  [/^egg, whole, cooked, scrambled/, 'anda bhurji scrambled'],
  [/^chicken, broilers or fryers, breast, meat only, cooked, roasted/, 'chicken breast'],
  [/^cereals, oats, regular and quick, not fortified, dry/, 'oats rolled'],
  [/^beverages, protein powder whey based/, 'whey protein'],
  [/^peanut butter, smooth style, with salt/, 'peanut butter'],
  [/^sugars, granulated/, 'cheeni chini sugar'],
  [/^nuts, coconut meat, raw/, 'nariyal'],
  [/^nuts, cashew nuts, raw/, 'kaju'],
  [/^nuts, almonds$/, 'badam'],
  [/^beverages, tea, black, brewed/, 'chai tea'],
];

const { foods: indb, units } = await loadIndb();
const usda = loadUsda();

// Plain ingredients neither dataset has (INDB is cooked dishes; USDA has no paneer). Values are
// the average of Indian package labels, checked on Open Food Facts; source 'label' shows that.
const CURATED = [
  {
    id: 'staple:paneer', name: 'Paneer (full-fat)', alias: 'paneer cottage cheese chhena malai',
    // Amul Malai Paneer 314 kcal, P 20, C 4.5, F 25 · iD Paneer 302 kcal, P 18, C 1.2, F 23 (per 100 g)
    per100: { kcal: 305, protein: 19, carbs: 2.5, fat: 24, satFat: 15, calcium: 480 },
    portions: [['1 cube', 15], ['1 small pack', 200]],
  },
  {
    id: 'staple:paneer-fried', name: 'Paneer, shallow fried (about 1 tsp oil per 100 g)', alias: 'fried paneer paneer fry roasted paneer tikka',
    // full-fat paneer above + 5 g oil absorbed per 100 g
    per100: { kcal: 335, protein: 18, carbs: 2.4, fat: 27.5, satFat: 15.5, calcium: 460 },
    portions: [['1 cube', 15]],
  },
];
// Brands you buy (label values from Open Food Facts), so they're searchable without scanning.
CURATED.push(
  {
    id: 'off:8908003249070', name: 'Akshayakalpa Malai Paneer', alias: 'paneer akshaya kalpa organic malai',
    per100: { kcal: 300, protein: 20.5, carbs: 0.5, fat: 24 }, portions: [['1 cube', 15], ['1 pack', 200]],
  },
  {
    id: 'off:8906177760971', name: 'Akshayakalpa High Protein Paneer', alias: 'paneer akshaya kalpa organic high protein',
    per100: { kcal: 213, protein: 28, carbs: 0.5, fat: 11 }, portions: [['1 cube', 15]],
  },
  // Milk labels give values per 100 ml, so these portions are in ml (grams = ml here).
  {
    // FatSecret / retailer listings: 58 kcal, P 3.1, C 4.25, F 3.2 per 100 ml
    id: 'brand:akshayakalpa-cow-milk', name: 'Akshayakalpa Organic Cow Milk', alias: 'milk akshaya kalpa organic cow full cream whole doodh',
    per100: { kcal: 58, protein: 3.1, carbs: 4.25, fat: 3.2 },
    portions: [['1 glass (250 ml)', 250], ['1 cup (200 ml)', 200], ['100 ml', 100]],
  },
  {
    // bigbasket listing: 33.9 kcal, P 3.3, C 4.5, F 0.3 per 100 ml
    id: 'brand:akshayakalpa-slim-milk', name: 'Akshayakalpa Organic Slim Milk', alias: 'milk akshaya kalpa organic slim skimmed toned doodh',
    per100: { kcal: 34, protein: 3.3, carbs: 4.5, fat: 0.3 },
    portions: [['1 glass (250 ml)', 250], ['1 pack (200 ml)', 200], ['100 ml', 100]],
  },
  {
    // Label: per 36 g scoop 124 kcal, P 24.1, C 4.0 (sugar 1.2), F 1.3, sodium 128 mg
    id: 'brand:superyou-yeast-protein-chocolate', name: 'SuperYou Chocolate Fermented Yeast Protein', category: 'Supplements',
    alias: 'super you superyou pro protein powder fermented yeast chocolate scoop shake',
    per100: { kcal: 345, protein: 67, carbs: 11.2, fat: 3.5, sugar: 3.3, sodium: 356 },
    portions: [['1 scoop', 36]],
  },
);
const curated = CURATED.map((c) => [c.id, c.name, 'label', NUTRIENTS.map((k) => c.per100[k] ?? null), c.portions, c.category ?? 'Dairy', c.alias]);

// Home-style dishes built from USDA ingredients, grams per 100 g of finished dish. INDB's versions
// of these are mostly vegetables and water (its "Chinese fried rice" is 121 kcal and 13 g carbs per
// 100 g, below plain cooked rice at 130 kcal and 28 g), so a mostly-rice home plate came out ~15% low.
const HOME_DISHES = [
  {
    id: 'home:veg-fried-rice', name: 'Vegetable fried rice (home-style)',
    alias: 'veg fried rice vegetable fried rice vegetable rice veg rice',
    parts: [['168878', 68], ['170472', 24], ['171017', 4], ['174277', 2]], // rice, mixed veg, sunflower oil, soy sauce
    portions: [['1 plate', 260], ['1 katori', 150]],
  },
  {
    id: 'home:veg-pulao', name: 'Vegetable pulao (home-style)',
    alias: 'veg pulao vegetable pulao pulav pulav vegetable rice veg rice',
    parts: [['168878', 70], ['170472', 24], ['173412', 4]], // rice, mixed veg, ghee
    portions: [['1 plate', 260], ['1 katori', 150]],
  },
];
const usdaById = new Map(usda.map((r) => [r[0].slice('usda:'.length), r]));
const homeDishes = HOME_DISHES.map((d) => {
  const per100 = NUTRIENTS.map((_, i) => {
    let sum = 0;
    for (const [id, grams] of d.parts) {
      const v = usdaById.get(id)?.[3][i];
      if (v == null) return null; // only report a nutrient every ingredient has
      sum += (v * grams) / 100;
    }
    return round(sum);
  });
  return [d.id, d.name, 'home', per100, d.portions, 'Indian dish', d.alias];
});

const out = { v: 1, built: new Date().toISOString().slice(0, 10), nutrients: NUTRIENTS, foods: [...curated, ...homeDishes, ...indb, ...usda] };
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(out));
console.log(`INDB: ${indb.length} dishes (${dropped.length} implausible rows dropped), USDA: ${usda.length} foods`);
console.log('INDB serving units:', [...units.entries()].sort((a, b) => b[1] - a[1]).map(([u, n]) => `${u} (${n})`).join(', '));
for (const [re] of ALIASES) {
  const hits = aliasHits.get(re) ?? [];
  if (!hits.length) console.log('ALIAS MATCHED NOTHING:', re);
}
console.log(`Aliased ${[...aliasHits.values()].reduce((s, h) => s + h.length, 0)} foods`);
console.log(`Wrote ${outFile} (${(fs.statSync(outFile).size / 1024).toFixed(0)} KB)`);
