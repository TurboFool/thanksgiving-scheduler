import type { MealItem } from './types';

export const DISH_COLOR_PALETTE: string[] = [
  '#C2592B', // Roasted Terracotta
  '#2F6B4F', // Herb Sage
  '#7C3AED', // Plum
  '#0369A1', // Slate Blue
  '#B45309', // Warm Amber
  '#BE185D', // Cranberry
  '#0F766E', // Deep Teal
  '#4F46E5', // Indigo
  '#9A3412', // Chestnut
  '#4D7C0F', // Olive
];

export const PREHEAT_DISH_COLOR = '#B8862D';

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function getDishColor(
  item: Pick<MealItem, 'id' | 'name' | 'color'> | undefined,
  fallbackIndex = 0
): string {
  if (!item) {
    return DISH_COLOR_PALETTE[fallbackIndex % DISH_COLOR_PALETTE.length];
  }
  if (item.color) {
    return item.color;
  }
  if (item.name === 'Appliance Preheats') {
    return PREHEAT_DISH_COLOR;
  }
  const idx = hashString(item.name || item.id) % DISH_COLOR_PALETTE.length;
  return DISH_COLOR_PALETTE[idx];
}

export function getDishColorByName(
  dishName: string,
  colorMap: Map<string, string>
): string {
  const mapped = colorMap.get(dishName);
  if (mapped) return mapped;
  if (dishName === 'Appliance Preheats') return PREHEAT_DISH_COLOR;
  if (!dishName) return '#6B7280';
  return DISH_COLOR_PALETTE[hashString(dishName) % DISH_COLOR_PALETTE.length];
}
