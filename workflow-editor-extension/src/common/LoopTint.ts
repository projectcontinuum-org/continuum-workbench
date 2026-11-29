/**
 * Tint colours of loop nesting levels. Pure, with no dependencies beyond colour parsing, so the palette mapping can use it
 * without pulling in the loop condition builder.
 */

import { normalizeThemeColor } from './ThemeColor';

/** The deepest nesting level that has a look of its own; deeper loops are drawn like this one. */
export const MAX_LOOP_NESTING_LEVEL = 3;

/** Share of its tint colour a loop box lays over whatever is behind it (the canvas or the enclosing loop). */
export const LOOP_FILL_ALPHA = 0.16;

/**
 * Tint of a nesting level. The theme's accent colours are the candidates in order of depth; a theme may give two of
 * them the same colour (Continuum Dark uses one purple for primary and secondary), which would paint two depths alike,
 * so repeated colours are skipped. Deeper levels than there are distinct colours wrap around.
 */
export function loopTintColor(candidates: readonly string[], level: number): string {
    const seen = new Set<string>();
    const distinct = candidates.filter(candidate => {
        const key = normalizeThemeColor(candidate) ?? candidate;
        if (seen.has(key)) {
            return false;
        }
        seen.add(key);
        return true;
    });
    const safeLevel = Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
    return distinct[safeLevel % distinct.length];
}
