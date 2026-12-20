import type { MealStep } from './types';

export interface PrepAheadCandidateSuggestion {
  stepId: string;
  suggestedDaysBefore: number;
  reason: string;
  preservationNotes: string;
}

export function isPrepAheadCandidate(step: MealStep): boolean {
  if (step.movedToPrepAhead || step.stepKind === 'preheat' || step.status === 'done') {
    return false;
  }
  return step.canPrepEarly === true || (step.prepAheadDaysBefore ?? 0) > 0;
}

export function formatDaysBeforeLabel(days: number | undefined): string {
  const n = days ?? 1;
  if (n >= 2) return '2+ Days Before';
  if (n === 1) return '1 Day Before';
  return 'Earlier / Flexible';
}

export function formatDaysBeforeShort(days: number | undefined): string {
  const n = days ?? 0;
  if (n >= 1) return `${n}d early`;
  return 'Early';
}

const HEURISTIC_RULES: Array<{
  pattern: RegExp;
  days: number;
  reason: string;
  preservationNotes: string;
}> = [
  {
    pattern: /\b(cranberry|chutney|compote|relish|jam|vinaigrette|dressing|aioli)\b/i,
    days: 2,
    reason: 'Flavors deepen nicely after chilling ahead of meal day.',
    preservationNotes: 'Cool completely, store in an airtight container in the refrigerator.',
  },
  {
    pattern: /\b(stock|broth|consomm[eé]|fond)\b/i,
    days: 2,
    reason: 'Stocks and broths keep well refrigerated and skim easily when cold.',
    preservationNotes: 'Cool quickly and refrigerate airtight; skim solidified fat before reheating.',
  },
  {
    pattern: /\b(brine|marinat|dry[- ]brine|season\s*&\s*truss|rub|cure)\b/i,
    days: 1,
    reason: 'Seasoning or brining overnight improves flavor and texture.',
    preservationNotes: 'Cover or place uncovered on a rimmed tray in the refrigerator overnight.',
  },
  {
    pattern: /\b(pie|crust|dough|tart|cheesecake|pudding|mousse|custard|batter|cake|cookie)\b/i,
    days: 1,
    reason: 'Most desserts, crusts, and doughs chill well the day before.',
    preservationNotes: 'Wrap tightly or refrigerate; bring to room temp if needed before baking/serving.',
  },
  {
    pattern: /\b(peel|chop|dice|cube|slice|mince|trim|wash|shred|grate)\b/i,
    days: 1,
    reason: 'Pre-cutting vegetables or aromatics saves substantial meal-day prep time.',
    preservationNotes: 'Refrigerate airtight (submerge peeled potatoes in cold water).',
  },
];

/**
 * Offline heuristic detector for Meal-Day steps that can typically be prepared
 * 1–2+ days ahead and refrigerated safely.
 */
export function detectLocalPrepAheadCandidates(
  steps: MealStep[]
): PrepAheadCandidateSuggestion[] {
  const suggestions: PrepAheadCandidateSuggestion[] = [];
  for (const s of steps) {
    if (s.movedToPrepAhead || s.stepKind === 'preheat' || s.status !== 'pending') continue;
    if (s.canPrepEarly === true && (s.prepAheadDaysBefore ?? 0) > 0) continue;

    // Never suggest roasting/baking main meats that should be served fresh
    const text = `${s.title} ${s.dish} ${s.notes ?? ''}`;
    if (/\b(roast|carve|rest|broil|sear|toast|warm dinner rolls|mash & keep warm)\b/i.test(s.title)) {
      continue;
    }

    for (const rule of HEURISTIC_RULES) {
      if (rule.pattern.test(text)) {
        suggestions.push({
          stepId: s.id,
          suggestedDaysBefore: rule.days,
          reason: rule.reason,
          preservationNotes: s.preservationNotes?.trim() || rule.preservationNotes,
        });
        break;
      }
    }
  }
  return suggestions;
}
