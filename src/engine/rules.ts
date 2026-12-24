import { parseCard } from './cards.js';
// Bundled at build time (tsc copies it into dist/, Vite inlines it), so the engine runs the same in Node and the browser.
import houseRules from '../../config/rules.json' with { type: 'json' };

export type PassDirection = 'left' | 'right' | 'across' | 'hold';

export interface Rules {
  passCount: number;
  passRotation: PassDirection[];
  firstLeadCard: number;
  heartsMustBeBroken: boolean;
  queenOfSpadesLeadRequiresBroken: boolean;
  queenOfSpadesBreaksHearts: boolean;
  noPointsOnFirstTrick: boolean;
  heartPoints: number;
  queenOfSpadesPoints: number;
  control: { enabled: boolean; scoring: 'othersTake26' | 'subtract26' };
}

export const DEFAULT_RULES: Rules = {
  passCount: 3,
  passRotation: ['left', 'right', 'across', 'hold'],
  firstLeadCard: 0,
  heartsMustBeBroken: true,
  queenOfSpadesLeadRequiresBroken: true,
  queenOfSpadesBreaksHearts: false,
  noPointsOnFirstTrick: true,
  heartPoints: 1,
  queenOfSpadesPoints: 13,
  control: { enabled: true, scoring: 'othersTake26' },
};

export function totalPoints(r: Rules): number { return 13 * r.heartPoints + r.queenOfSpadesPoints; }

export function rulesFromJson(j: any): Rules {
  return {
    ...DEFAULT_RULES,
    ...j,
    firstLeadCard: typeof j.firstLeadCard === 'string' ? parseCard(j.firstLeadCard) : (j.firstLeadCard ?? 0),
    control: { ...DEFAULT_RULES.control, ...(j.control ?? {}) },
  };
}

let cached: Rules | null = null;
/** The house rules from config/rules.json. Edit that file, then rebuild. */
export function loadRules(): Rules {
  return (cached ??= rulesFromJson(houseRules));
}

/** Seat that `seat` passes to. Seats go clockwise: 0 -> 1 -> 2 -> 3 (left of 0 is 1). */
export function passTarget(seat: number, dir: PassDirection): number {
  switch (dir) {
    case 'left': return (seat + 1) % 4;
    case 'right': return (seat + 3) % 4;
    case 'across': return (seat + 2) % 4;
    case 'hold': return seat;
  }
}
/** Seat that passes to `seat`. */
export function passSource(seat: number, dir: PassDirection): number {
  switch (dir) {
    case 'left': return (seat + 3) % 4;
    case 'right': return (seat + 1) % 4;
    case 'across': return (seat + 2) % 4;
    case 'hold': return seat;
  }
}
