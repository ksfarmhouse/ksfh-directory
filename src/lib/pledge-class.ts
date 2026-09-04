// Pledge classes are ordered newest-first via pledge_classes.display_order.
// This mirrors the rule in supabase/migrations/0017_pledge_classes_back_to_1950.sql —
// keep the two in sync.

/** Names that aren't a PC 'YY class (e.g. the hidden 'Officer' row) sort last. */
export const UNPARSED_DISPLAY_ORDER = 99999;

// '00-'40 are read as 20xx, '41-'99 as 19xx. Alumni go back to 1950, so the
// pivot only needs to stay ahead of the current year.
const CENTURY_PIVOT = 40;

const PLEDGE_CLASS_RE = /^PC '(\d{2})(?:\.(\d+))?$/;

/**
 * Sort key for a pledge class name, ascending = newest first.
 * `PC '19` -> 8100, `PC '18.2` -> 8198, `PC '18` -> 8200, `PC '50` -> 15000.
 */
export function pledgeClassDisplayOrder(name: string): number {
  const match = PLEDGE_CLASS_RE.exec(name.trim());
  if (!match) return UNPARSED_DISPLAY_ORDER;

  const twoDigit = parseInt(match[1], 10);
  const year = (twoDigit <= CENTURY_PIVOT ? 2000 : 1900) + twoDigit;
  const subIndex = match[2] ? parseInt(match[2], 10) : 0;

  // * 100 leaves room for mid-year classes to slot in above the base class.
  return (2100 - year) * 100 - subIndex;
}
