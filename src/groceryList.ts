import type {
  EventGroceryState,
  GroceryExtraAdjustment,
  MealItem,
  SmartConsolidatedGroceryItem,
} from './types';
import { formatKitchenQuantity, scaleIngredients } from './recipeScaler';

export type UnitFamily = 'volume' | 'weight' | 'count' | 'none';

export interface ParsedIngredient {
  raw: string;
  qty: number | null;
  unit: string;
  unitFamily: UnitFamily;
  canonicalKey: string;
  displayName: string;
}

export interface GroceryBreakdownEntry {
  dishName: string;
  dishId: string;
  rawLine: string;
  parsed: ParsedIngredient;
}

export interface ConsolidatedGroceryItem {
  key: string;
  canonicalKey: string;
  name: string;
  totalDisplay: string;
  grossTotalDisplay: string;
  recipeTotalDisplay: string;
  extra?: GroceryExtraAdjustment;
  onHandText?: string;
  coveredByOnHand?: boolean;
  breakdown: GroceryBreakdownEntry[];
  dishNames: string[];
  isShared: boolean;
}

export interface DishGrocerySection {
  dishId: string;
  dishName: string;
  portionMultiplier: number;
  items: ConsolidatedGroceryItem[];
}

export interface GroceryListResult {
  sharedItems: ConsolidatedGroceryItem[];
  dishSections: DishGrocerySection[];
  dishesMissingIngredients: MealItem[];
  sourceHash: string;
}

const UNICODE_FRACTIONS: Record<string, string> = {
  '½': '1/2',
  '⅓': '1/3',
  '⅔': '2/3',
  '¼': '1/4',
  '¾': '3/4',
  '⅕': '1/5',
  '⅖': '2/5',
  '⅗': '3/5',
  '⅘': '4/5',
  '⅙': '1/6',
  '⅚': '5/6',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
};

// Volume normalized to teaspoons (tsp)
const VOLUME_UNITS: Record<string, { canonical: string; toTsp: number }> = {
  tsp: { canonical: 'tsp', toTsp: 1 },
  tsps: { canonical: 'tsp', toTsp: 1 },
  teaspoon: { canonical: 'tsp', toTsp: 1 },
  teaspoons: { canonical: 'tsp', toTsp: 1 },
  tbsp: { canonical: 'tbsp', toTsp: 3 },
  tbsps: { canonical: 'tbsp', toTsp: 3 },
  tbs: { canonical: 'tbsp', toTsp: 3 },
  tablespoon: { canonical: 'tbsp', toTsp: 3 },
  tablespoons: { canonical: 'tbsp', toTsp: 3 },
  'fl oz': { canonical: 'fl oz', toTsp: 6 },
  floz: { canonical: 'fl oz', toTsp: 6 },
  cup: { canonical: 'cup', toTsp: 48 },
  cups: { canonical: 'cup', toTsp: 48 },
  pt: { canonical: 'pint', toTsp: 96 },
  pint: { canonical: 'pint', toTsp: 96 },
  pints: { canonical: 'pint', toTsp: 96 },
  qt: { canonical: 'quart', toTsp: 192 },
  quart: { canonical: 'quart', toTsp: 192 },
  quarts: { canonical: 'quart', toTsp: 192 },
  gal: { canonical: 'gallon', toTsp: 768 },
  gallon: { canonical: 'gallon', toTsp: 768 },
  gallons: { canonical: 'gallon', toTsp: 768 },
  ml: { canonical: 'ml', toTsp: 0.202884 },
  milliliter: { canonical: 'ml', toTsp: 0.202884 },
  milliliters: { canonical: 'ml', toTsp: 0.202884 },
  l: { canonical: 'L', toTsp: 202.884 },
  liter: { canonical: 'L', toTsp: 202.884 },
  liters: { canonical: 'L', toTsp: 202.884 },
  stick: { canonical: 'stick', toTsp: 24 }, // 1 US butter stick = 1/2 cup = 8 tbsp = 24 tsp
  sticks: { canonical: 'stick', toTsp: 24 },
};

// Weight normalized to ounces (oz)
const WEIGHT_UNITS: Record<string, { canonical: string; toOz: number }> = {
  oz: { canonical: 'oz', toOz: 1 },
  ounce: { canonical: 'oz', toOz: 1 },
  ounces: { canonical: 'oz', toOz: 1 },
  lb: { canonical: 'lb', toOz: 16 },
  lbs: { canonical: 'lb', toOz: 16 },
  pound: { canonical: 'lb', toOz: 16 },
  pounds: { canonical: 'lb', toOz: 16 },
  g: { canonical: 'g', toOz: 0.035274 },
  gram: { canonical: 'g', toOz: 0.035274 },
  grams: { canonical: 'g', toOz: 0.035274 },
  kg: { canonical: 'kg', toOz: 35.274 },
  kilogram: { canonical: 'kg', toOz: 35.274 },
  kilograms: { canonical: 'kg', toOz: 35.274 },
};

const COUNT_UNITS: Record<string, string> = {
  clove: 'clove',
  cloves: 'clove',
  can: 'can',
  cans: 'can',
  bag: 'bag',
  bags: 'bag',
  bunch: 'bunch',
  bunches: 'bunch',
  sprig: 'sprig',
  sprigs: 'sprig',
  head: 'head',
  heads: 'head',
  stalk: 'stalk',
  stalks: 'stalk',
  slice: 'slice',
  slices: 'slice',
  loaf: 'loaf',
  loaves: 'loaf',
  package: 'pkg',
  packages: 'pkg',
  pkg: 'pkg',
  pkgs: 'pkg',
  jar: 'jar',
  jars: 'jar',
  box: 'box',
  boxes: 'box',
  pinch: 'pinch',
  pinches: 'pinch',
  dash: 'dash',
  dashes: 'dash',
};

const LEADING_MODIFIERS = new Set([
  'unsalted',
  'salted',
  'melted',
  'softened',
  'cold',
  'chilled',
  'warm',
  'room-temperature',
  'fresh',
  'freshly',
  'dried',
  'minced',
  'chopped',
  'diced',
  'sliced',
  'grated',
  'shredded',
  'cubed',
  'peeled',
  'crushed',
  'ground',
  'kosher',
  'sea',
  'all-purpose',
  'granulated',
  'packed',
  'large',
  'medium',
  'small',
  'whole',
  'raw',
  'cooked',
  'finely',
  'coarsely',
  'roughly',
  'thinly',
  'trimmed',
  'halved',
  'quartered',
  'divided',
]);

// Protect specific ingredients where stripping the first modifier would distort identity
const PROTECTED_PHRASES = [
  'brown sugar',
  'powdered sugar',
  'heavy cream',
  'sour cream',
  'whipping cream',
  'cream cheese',
  'cream of mushroom soup',
  'cream of chicken soup',
  'chicken broth',
  'chicken stock',
  'beef broth',
  'vegetable broth',
  'turkey stock',
  'garlic powder',
  'onion powder',
  'black pepper',
  'white pepper',
  'cayenne pepper',
  'red pepper',
  'bell pepper',
  'olive oil',
  'vegetable oil',
  'canola oil',
  'sesame oil',
  'yellow onion',
  'red onion',
  'white onion',
  'green onion',
  'sweet onion',
  'yukon gold potato',
  'sweet potato',
  'russet potato',
  'green bean',
  'crispy fried onion',
  'orange zest',
  'lemon zest',
  'lemon juice',
  'lime juice',
  'orange juice',
  'sourdough bread',
  'dinner roll',
  'baking powder',
  'baking soda',
];

function normalizeUnicodeFractions(text: string): string {
  let out = text;
  for (const [uni, ascii] of Object.entries(UNICODE_FRACTIONS)) {
    out = out.replace(new RegExp(`(\\d)${uni}`, 'g'), `$1 ${ascii}`);
    out = out.replace(new RegExp(uni, 'g'), ascii);
  }
  return out;
}

function parseNumberToken(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const mixed = trimmed.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) {
    const den = Number(mixed[3]);
    if (den !== 0) return Number(mixed[1]) + Number(mixed[2]) / den;
  }

  const frac = trimmed.match(/^(\d+)\/(\d+)$/);
  if (frac) {
    const den = Number(frac[2]);
    if (den !== 0) return Number(frac[1]) / den;
  }

  const val = Number(trimmed);
  return Number.isFinite(val) ? val : null;
}

function singularizeWord(word: string): string {
  if (word === 'potatoes') return 'potato';
  if (word === 'tomatoes') return 'tomato';
  if (word === 'loaves') return 'loaf';
  if (word.endsWith('berries')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word === 'cloves' || word === 'onions' || word === 'carrots' || word === 'sprigs' || word === 'stalks' || word === 'beans' || word === 'rolls' || word === 'lemons' || word === 'limes' || word === 'oranges' || word === 'shallots') {
    return word.slice(0, -1);
  }
  return word;
}

function singularizePhrase(phrase: string): string {
  const parts = phrase.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  parts[parts.length - 1] = singularizeWord(parts[parts.length - 1]);
  return parts.join(' ');
}

function titleCase(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function normalizeIngredientName(rawName: string): { canonicalKey: string; displayName: string } {
  // Remove parenthetical notes and trailing preparation clauses after a comma
  let cleaned = rawName
    .replace(/\([^)]*\)/g, ' ')
    .replace(/,.*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  cleaned = cleaned.replace(/^(?:of|a|an)\s+/, '').trim();
  const singularRaw = singularizePhrase(cleaned);

  // Check if any protected phrase is contained so we don't strip meaningful adjectives
  for (const phrase of PROTECTED_PHRASES) {
    if (singularRaw === phrase || singularRaw.endsWith(` ${phrase}`)) {
      return {
        canonicalKey: phrase,
        displayName: titleCase(phrase),
      };
    }
  }

  // Strip leading non-essential modifiers while keeping at least one word
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  while (tokens.length > 1 && LEADING_MODIFIERS.has(tokens[0])) {
    tokens.shift();
  }

  const stripped = singularizePhrase(tokens.join(' '));
  // Re-check protected phrases after stripping (e.g. "fresh green bean" -> "green bean")
  for (const phrase of PROTECTED_PHRASES) {
    if (stripped === phrase || stripped.endsWith(` ${phrase}`)) {
      return {
        canonicalKey: phrase,
        displayName: titleCase(phrase),
      };
    }
  }

  const finalKey = stripped.replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, ' ').trim();
  return {
    canonicalKey: finalKey || cleaned,
    displayName: titleCase(finalKey || cleaned),
  };
}

export function parseQuantityAndUnit(text: string): {
  qty: number | null;
  unit: string;
  unitFamily: UnitFamily;
  rest: string;
} {
  let working = normalizeUnicodeFractions(text).replace(/^\s*[-•*]\s*/, '').trim();
  if (!working) return { qty: null, unit: '', unitFamily: 'none', rest: '' };

  const qtyPattern = '(\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?)';
  const rangeRegex = new RegExp(`^${qtyPattern}\\s*(?:-|–|to)\\s*${qtyPattern}\\s*(.*)$`, 'i');
  const rangeMatch = working.match(rangeRegex);

  let qty: number | null = null;
  if (rangeMatch) {
    const q1 = parseNumberToken(rangeMatch[1]);
    const q2 = parseNumberToken(rangeMatch[2]);
    // Use the upper bound of a range so shoppers buy enough
    qty = q2 ?? q1;
    working = rangeMatch[3].trim();
  } else {
    const singleRegex = new RegExp(`^${qtyPattern}\\s*(.*)$`);
    const singleMatch = working.match(singleRegex);
    if (singleMatch) {
      qty = parseNumberToken(singleMatch[1]);
      working = singleMatch[2].trim();
    }
  }

  if (qty === null) {
    return { qty: null, unit: '', unitFamily: 'none', rest: working };
  }

  // Try 2-word unit first ("fl oz")
  const flOzMatch = working.match(/^(fl\.?\s*oz\.?)\b\s*(.*)$/i);
  if (flOzMatch) {
    return { qty, unit: 'fl oz', unitFamily: 'volume', rest: flOzMatch[2].trim() };
  }

  // Try 1-word unit
  const wordMatch = working.match(/^([a-zA-Z]+)\.?\b\s*(.*)$/);
  if (wordMatch) {
    const rawUnit = wordMatch[1].toLowerCase();
    const after = wordMatch[2].trim();
    if (VOLUME_UNITS[rawUnit]) {
      return {
        qty,
        unit: VOLUME_UNITS[rawUnit].canonical,
        unitFamily: 'volume',
        rest: after,
      };
    }
    if (WEIGHT_UNITS[rawUnit]) {
      return {
        qty,
        unit: WEIGHT_UNITS[rawUnit].canonical,
        unitFamily: 'weight',
        rest: after,
      };
    }
    if (COUNT_UNITS[rawUnit]) {
      return {
        qty,
        unit: COUNT_UNITS[rawUnit],
        unitFamily: 'count',
        rest: after,
      };
    }
  }

  return { qty, unit: '', unitFamily: 'count', rest: working };
}

export function parseIngredientLine(rawLine: string): ParsedIngredient {
  const { qty, unit, unitFamily, rest } = parseQuantityAndUnit(rawLine);
  const { canonicalKey, displayName } = normalizeIngredientName(rest || rawLine);
  return {
    raw: rawLine.trim(),
    qty,
    unit,
    unitFamily,
    canonicalKey,
    displayName: displayName || rawLine.trim(),
  };
}

function formatPluralUnit(qty: number, unit: string): string {
  if (!unit) return formatKitchenQuantity(qty);
  const formattedQty = formatKitchenQuantity(qty);
  const isPlural = qty > 1.04;
  if (unit === 'tsp' || unit === 'tbsp' || unit === 'oz' || unit === 'lb' || unit === 'fl oz' || unit === 'ml' || unit === 'L' || unit === 'g' || unit === 'kg' || unit === 'pkg') {
    return `${formattedQty} ${unit}`;
  }
  if (unit === 'bunch') return `${formattedQty} ${isPlural ? 'bunches' : 'bunch'}`;
  if (unit === 'pinch') return `${formattedQty} ${isPlural ? 'pinches' : 'pinch'}`;
  if (unit === 'dash') return `${formattedQty} ${isPlural ? 'dashes' : 'dash'}`;
  if (unit === 'box') return `${formattedQty} ${isPlural ? 'boxes' : 'box'}`;
  if (unit === 'loaf') return `${formattedQty} ${isPlural ? 'loaves' : 'loaf'}`;
  return `${formattedQty} ${isPlural ? `${unit}s` : unit}`;
}

function formatVolumeFromTsp(totalTsp: number, isButter: boolean): string {
  if (totalTsp <= 0) return '';
  if (totalTsp >= 12) {
    const cups = totalTsp / 48;
    const cupStr = formatPluralUnit(cups, 'cup');
    if (isButter) {
      const sticks = totalTsp / 24;
      const stickStr = formatPluralUnit(sticks, 'stick');
      return `${cupStr} (${stickStr})`;
    }
    return cupStr;
  }
  if (totalTsp >= 3) {
    const tbsp = totalTsp / 3;
    return formatPluralUnit(tbsp, 'tbsp');
  }
  return formatPluralUnit(totalTsp, 'tsp');
}

function formatWeightFromOz(totalOz: number): string {
  if (totalOz <= 0) return '';
  if (totalOz >= 16) {
    return formatPluralUnit(totalOz / 16, 'lb');
  }
  return formatPluralUnit(totalOz, 'oz');
}

interface AmountBucket {
  volumeTsp: number;
  weightOz: number;
  counts: Map<string, number>;
  unparsedCount: number;
  extraTextParts: string[];
}

function addParsedAmount(bucket: AmountBucket, qty: number | null, unit: string, unitFamily: UnitFamily): boolean {
  if (qty === null || qty <= 0) return false;
  if (unitFamily === 'volume' && VOLUME_UNITS[unit.toLowerCase()]) {
    bucket.volumeTsp += qty * VOLUME_UNITS[unit.toLowerCase()].toTsp;
    return true;
  }
  if (unitFamily === 'weight' && WEIGHT_UNITS[unit.toLowerCase()]) {
    bucket.weightOz += qty * WEIGHT_UNITS[unit.toLowerCase()].toOz;
    return true;
  }
  if (unitFamily === 'count') {
    bucket.counts.set(unit, (bucket.counts.get(unit) ?? 0) + qty);
    return true;
  }
  return false;
}

function formatAmountBucket(bucket: AmountBucket, isButter: boolean): string {
  const parts: string[] = [];
  if (bucket.volumeTsp > 0) {
    parts.push(formatVolumeFromTsp(bucket.volumeTsp, isButter));
  }
  if (bucket.weightOz > 0) {
    parts.push(formatWeightFromOz(bucket.weightOz));
  }
  for (const [unit, qty] of bucket.counts.entries()) {
    parts.push(formatPluralUnit(qty, unit));
  }
  const base = parts.join(' + ');
  if (bucket.extraTextParts.length > 0) {
    const extraJoined = bucket.extraTextParts.join(' + ');
    return base ? `${base} + ${extraJoined}` : extraJoined;
  }
  return base || 'As needed';
}

function subtractParsedAmount(
  bucket: AmountBucket,
  onHandText: string
): { subtracted: boolean; covered: boolean } {
  const parsed = parseQuantityAndUnit(onHandText.trim());
  if (parsed.qty === null || parsed.qty <= 0) {
    return { subtracted: false, covered: false };
  }

  let subtracted = false;
  if (
    parsed.unitFamily === 'volume' &&
    bucket.volumeTsp > 0 &&
    VOLUME_UNITS[parsed.unit.toLowerCase()]
  ) {
    bucket.volumeTsp = Math.max(0, bucket.volumeTsp - parsed.qty * VOLUME_UNITS[parsed.unit.toLowerCase()].toTsp);
    if (bucket.volumeTsp <= 0.05) bucket.volumeTsp = 0;
    subtracted = true;
  } else if (
    parsed.unitFamily === 'weight' &&
    bucket.weightOz > 0 &&
    WEIGHT_UNITS[parsed.unit.toLowerCase()]
  ) {
    bucket.weightOz = Math.max(0, bucket.weightOz - parsed.qty * WEIGHT_UNITS[parsed.unit.toLowerCase()].toOz);
    if (bucket.weightOz <= 0.05) bucket.weightOz = 0;
    subtracted = true;
  } else if (parsed.unitFamily === 'count' && bucket.counts.has(parsed.unit)) {
    const rem = (bucket.counts.get(parsed.unit) ?? 0) - parsed.qty;
    if (rem <= 0.01) bucket.counts.delete(parsed.unit);
    else bucket.counts.set(parsed.unit, rem);
    subtracted = true;
  }

  const remainingEmpty =
    bucket.volumeTsp <= 0 &&
    bucket.weightOz <= 0 &&
    bucket.counts.size === 0 &&
    bucket.extraTextParts.length === 0;

  return { subtracted, covered: subtracted && remainingEmpty };
}

export function computeRemainingFromText(
  baseQtyText: string,
  onHandText?: string,
  isButter = false
): { remainingDisplay: string; coveredByOnHand: boolean } {
  const trimmedBase = baseQtyText.trim();
  const trimmedOnHand = onHandText?.trim();
  if (!trimmedOnHand) {
    return { remainingDisplay: trimmedBase, coveredByOnHand: false };
  }
  const parsedBase = parseQuantityAndUnit(trimmedBase);
  if (parsedBase.qty === null || parsedBase.qty <= 0) {
    return { remainingDisplay: trimmedBase, coveredByOnHand: false };
  }
  const bucket: AmountBucket = {
    volumeTsp: 0,
    weightOz: 0,
    counts: new Map(),
    unparsedCount: 0,
    extraTextParts: [],
  };
  const added = addParsedAmount(bucket, parsedBase.qty, parsedBase.unit, parsedBase.unitFamily);
  if (!added) {
    return { remainingDisplay: trimmedBase, coveredByOnHand: false };
  }
  const { subtracted, covered } = subtractParsedAmount(bucket, trimmedOnHand);
  if (!subtracted) {
    return { remainingDisplay: trimmedBase, coveredByOnHand: false };
  }
  if (covered) {
    return { remainingDisplay: '0 needed', coveredByOnHand: true };
  }
  return { remainingDisplay: formatAmountBucket(bucket, isButter), coveredByOnHand: false };
}

function computeTotals(
  entries: GroceryBreakdownEntry[],
  canonicalKey: string,
  extra?: GroceryExtraAdjustment,
  onHandText?: string
): {
  recipeTotalDisplay: string;
  grossTotalDisplay: string;
  totalDisplay: string;
  coveredByOnHand: boolean;
} {
  const isButter = canonicalKey === 'butter';
  const recipeBucket: AmountBucket = {
    volumeTsp: 0,
    weightOz: 0,
    counts: new Map(),
    unparsedCount: 0,
    extraTextParts: [],
  };

  for (const e of entries) {
    const added = addParsedAmount(recipeBucket, e.parsed.qty, e.parsed.unit, e.parsed.unitFamily);
    if (!added) recipeBucket.unparsedCount += 1;
  }

  const recipeTotalDisplay = formatAmountBucket(recipeBucket, isButter);

  const grossBucket: AmountBucket = {
    volumeTsp: recipeBucket.volumeTsp,
    weightOz: recipeBucket.weightOz,
    counts: new Map(recipeBucket.counts),
    unparsedCount: recipeBucket.unparsedCount,
    extraTextParts: [],
  };

  let grossTotalDisplay = recipeTotalDisplay;
  if (extra?.amountText?.trim()) {
    const extraTrimmed = extra.amountText.trim();
    const parsedExtra = parseQuantityAndUnit(extraTrimmed);
    const canMerge =
      parsedExtra.qty !== null &&
      ((parsedExtra.unitFamily === 'volume' &&
        (grossBucket.volumeTsp > 0 || (grossBucket.weightOz === 0 && grossBucket.counts.size === 0))) ||
        (parsedExtra.unitFamily === 'weight' &&
          (grossBucket.weightOz > 0 || (grossBucket.volumeTsp === 0 && grossBucket.counts.size === 0))) ||
        (parsedExtra.unitFamily === 'count' &&
          (grossBucket.counts.has(parsedExtra.unit) ||
            (grossBucket.volumeTsp === 0 && grossBucket.weightOz === 0 && grossBucket.counts.size === 0))));

    if (canMerge && addParsedAmount(grossBucket, parsedExtra.qty, parsedExtra.unit, parsedExtra.unitFamily)) {
      grossTotalDisplay = formatAmountBucket(grossBucket, isButter);
    } else {
      grossBucket.extraTextParts.push(extraTrimmed);
      grossTotalDisplay =
        recipeTotalDisplay === 'As needed'
          ? extraTrimmed
          : `${recipeTotalDisplay} + ${extraTrimmed}`;
    }
  }

  if (!onHandText?.trim()) {
    return {
      recipeTotalDisplay,
      grossTotalDisplay,
      totalDisplay: grossTotalDisplay,
      coveredByOnHand: false,
    };
  }

  const remBucket: AmountBucket = {
    volumeTsp: grossBucket.volumeTsp,
    weightOz: grossBucket.weightOz,
    counts: new Map(grossBucket.counts),
    unparsedCount: grossBucket.unparsedCount,
    extraTextParts: [...grossBucket.extraTextParts],
  };

  const { subtracted, covered } = subtractParsedAmount(remBucket, onHandText);
  if (!subtracted) {
    return {
      recipeTotalDisplay,
      grossTotalDisplay,
      totalDisplay: grossTotalDisplay,
      coveredByOnHand: false,
    };
  }

  if (covered) {
    return {
      recipeTotalDisplay,
      grossTotalDisplay,
      totalDisplay: '0 needed',
      coveredByOnHand: true,
    };
  }

  return {
    recipeTotalDisplay,
    grossTotalDisplay,
    totalDisplay: formatAmountBucket(remBucket, isButter),
    coveredByOnHand: false,
  };
}

export function computeGrocerySourceHash(mealItems: MealItem[]): string {
  const signature = mealItems
    .map((it) => `${it.id}:${it.portionMultiplier ?? 1}:${(it.ingredients ?? []).join('|')}`)
    .join(';;');
  let hash = 5381;
  for (let i = 0; i < signature.length; i++) {
    hash = (hash * 33) ^ signature.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

export function buildGroceryList(
  mealItems: MealItem[],
  groceryState?: EventGroceryState
): GroceryListResult {
  const grouped = new Map<string, { displayName: string; entries: GroceryBreakdownEntry[] }>();
  const dishesMissingIngredients: MealItem[] = [];

  for (const item of mealItems) {
    const rawIngredients = (item.ingredients ?? []).map((l) => l.trim()).filter(Boolean);
    if (rawIngredients.length === 0) {
      dishesMissingIngredients.push(item);
      continue;
    }

    const mult = item.portionMultiplier && item.portionMultiplier > 0 ? item.portionMultiplier : 1;
    const scaledLines = scaleIngredients(rawIngredients, mult);

    for (const line of scaledLines) {
      const parsed = parseIngredientLine(line);
      const bucket = grouped.get(parsed.canonicalKey) ?? {
        displayName: parsed.displayName,
        entries: [],
      };
      bucket.entries.push({
        dishId: item.id,
        dishName: item.name,
        rawLine: line,
        parsed,
      });
      grouped.set(parsed.canonicalKey, bucket);
    }
  }

  const sharedItems: ConsolidatedGroceryItem[] = [];
  const dishBuckets = new Map<string, ConsolidatedGroceryItem[]>();

  for (const [canonicalKey, group] of grouped.entries()) {
    const dishNames = Array.from(new Set(group.entries.map((e) => e.dishName)));
    if (dishNames.length >= 2) {
      const key = `shared:${canonicalKey}`;
      const extra = groceryState?.extras[key];
      const onHandText = groceryState?.onHand?.[key];
      const { recipeTotalDisplay, grossTotalDisplay, totalDisplay, coveredByOnHand } =
        computeTotals(group.entries, canonicalKey, extra, onHandText);
      sharedItems.push({
        key,
        canonicalKey,
        name: group.displayName,
        totalDisplay,
        grossTotalDisplay,
        recipeTotalDisplay,
        extra,
        onHandText,
        coveredByOnHand,
        breakdown: group.entries,
        dishNames,
        isShared: true,
      });
    } else {
      const dishId = group.entries[0].dishId;
      const key = `dish:${dishId}:${canonicalKey}`;
      const extra = groceryState?.extras[key];
      const onHandText = groceryState?.onHand?.[key];
      const { recipeTotalDisplay, grossTotalDisplay, totalDisplay, coveredByOnHand } =
        computeTotals(group.entries, canonicalKey, extra, onHandText);
      const list = dishBuckets.get(dishId) ?? [];
      list.push({
        key,
        canonicalKey,
        name: group.displayName,
        totalDisplay,
        grossTotalDisplay,
        recipeTotalDisplay,
        extra,
        onHandText,
        coveredByOnHand,
        breakdown: group.entries,
        dishNames,
        isShared: false,
      });
      dishBuckets.set(dishId, list);
    }
  }

  sharedItems.sort((a, b) => a.name.localeCompare(b.name));

  const dishSections: DishGrocerySection[] = [];
  for (const item of mealItems) {
    const items = dishBuckets.get(item.id);
    if (!items || items.length === 0) continue;
    items.sort((a, b) => a.name.localeCompare(b.name));
    dishSections.push({
      dishId: item.id,
      dishName: item.name,
      portionMultiplier: item.portionMultiplier ?? 1,
      items,
    });
  }

  return {
    sharedItems,
    dishSections,
    dishesMissingIngredients,
    sourceHash: computeGrocerySourceHash(mealItems),
  };
}

export function formatSmartExtraDisplay(
  baseQty: string,
  extra?: GroceryExtraAdjustment
): string {
  if (!extra?.amountText?.trim()) return baseQty;
  return baseQty ? `${baseQty} + ${extra.amountText.trim()}` : extra.amountText.trim();
}

export function getActiveGroceryKeys(
  result: GroceryListResult,
  groceryState?: EventGroceryState
): string[] {
  const smart = groceryState?.smartSnapshot?.items;
  if (smart && smart.length > 0) {
    return smart.map((i) => i.key);
  }
  return [
    ...result.sharedItems.map((i) => i.key),
    ...result.dishSections.flatMap((s) => s.items.map((i) => i.key)),
  ];
}

export function formatGroceryListText(
  eventName: string,
  result: GroceryListResult,
  groceryState: EventGroceryState | undefined,
  mode: 'pantry' | 'shopping'
): string {
  const statuses = groceryState?.statuses ?? {};
  const extras = groceryState?.extras ?? {};
  const onHandMap = groceryState?.onHand ?? {};
  const manualItems = groceryState?.manualItems ?? [];
  const smartItems = groceryState?.smartSnapshot?.items;

  const lines: string[] = [];
  lines.push(`${eventName} — Grocery List (${mode === 'shopping' ? 'Shopping Mode' : 'Pantry Check'})`);
  lines.push('');

  const shouldInclude = (status: string) => (mode === 'shopping' ? status !== 'have' : true);
  const checkbox = (status: string) => {
    if (status === 'bought') return '[x]';
    if (status === 'have') return '[have]';
    return '[ ]';
  };

  if (smartItems && smartItems.length > 0) {
    const shared = smartItems.filter((i) => i.isShared && shouldInclude(statuses[i.key] ?? 'need'));
    if (shared.length > 0) {
      lines.push('SHARED INGREDIENTS');
      for (const i of shared) {
        const st = statuses[i.key] ?? 'need';
        const extra = extras[i.key];
        const gross = formatSmartExtraDisplay(i.displayQuantity, extra);
        const onHand = onHandMap[i.key];
        const { remainingDisplay } = computeRemainingFromText(
          gross,
          onHand,
          i.name.toLowerCase().includes('butter')
        );
        const note = extra?.note ? ` (${extra.note})` : '';
        const haveNote = onHand ? ` [have ${onHand}]` : '';
        lines.push(`  ${checkbox(st)} ${i.name} — ${remainingDisplay}${note}${haveNote} [${i.dishes.join(', ')}]`);
      }
      lines.push('');
    }
    const perDish = new Map<string, SmartConsolidatedGroceryItem[]>();
    for (const i of smartItems) {
      if (i.isShared || !shouldInclude(statuses[i.key] ?? 'need')) continue;
      const d = i.dishes[0] || 'Other';
      const arr = perDish.get(d) ?? [];
      arr.push(i);
      perDish.set(d, arr);
    }
    for (const [dish, items] of perDish.entries()) {
      lines.push(dish.toUpperCase());
      for (const i of items) {
        const st = statuses[i.key] ?? 'need';
        const extra = extras[i.key];
        const gross = formatSmartExtraDisplay(i.displayQuantity, extra);
        const onHand = onHandMap[i.key];
        const { remainingDisplay } = computeRemainingFromText(
          gross,
          onHand,
          i.name.toLowerCase().includes('butter')
        );
        const note = extra?.note ? ` (${extra.note})` : '';
        const haveNote = onHand ? ` [have ${onHand}]` : '';
        lines.push(`  ${checkbox(st)} ${i.name} — ${remainingDisplay}${note}${haveNote}`);
      }
      lines.push('');
    }
  } else {
    const visibleShared = result.sharedItems.filter((i) => shouldInclude(statuses[i.key] ?? 'need'));
    if (visibleShared.length > 0) {
      lines.push('SHARED INGREDIENTS');
      for (const i of visibleShared) {
        const st = statuses[i.key] ?? 'need';
        const note = i.extra?.note ? ` (${i.extra.note})` : '';
        const haveNote = i.onHandText ? ` [have ${i.onHandText}]` : '';
        lines.push(`  ${checkbox(st)} ${i.name} — ${i.totalDisplay}${note}${haveNote} [${i.dishNames.join(', ')}]`);
      }
      lines.push('');
    }
    for (const sec of result.dishSections) {
      const visible = sec.items.filter((i) => shouldInclude(statuses[i.key] ?? 'need'));
      if (visible.length === 0) continue;
      const multLabel =
        Math.abs(sec.portionMultiplier - 1) > 1e-4 ? ` (${sec.portionMultiplier}x)` : '';
      lines.push(`${sec.dishName.toUpperCase()}${multLabel}`);
      for (const i of visible) {
        const st = statuses[i.key] ?? 'need';
        const note = i.extra?.note ? ` (${i.extra.note})` : '';
        const haveNote = i.onHandText ? ` [have ${i.onHandText}]` : '';
        lines.push(`  ${checkbox(st)} ${i.name} — ${i.totalDisplay}${note}${haveNote}`);
      }
      lines.push('');
    }
  }

  const visibleManual = manualItems.filter((m) => shouldInclude(m.status));
  if (visibleManual.length > 0) {
    lines.push('MANUAL / EXTRA ITEMS');
    for (const m of visibleManual) {
      const qtyStr = m.quantity
        ? computeRemainingFromText(m.quantity, m.onHand, m.name.toLowerCase().includes('butter'))
            .remainingDisplay
        : '';
      const qty = qtyStr ? ` — ${qtyStr}` : '';
      const note = m.note ? ` (${m.note})` : '';
      const haveNote = m.onHand ? ` [have ${m.onHand}]` : '';
      lines.push(`  ${checkbox(m.status)} ${m.name}${qty}${note}${haveNote}`);
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}
