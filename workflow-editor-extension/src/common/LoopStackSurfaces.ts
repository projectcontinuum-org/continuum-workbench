/**
 * Backgrounds that loop captions, icons and member badges really sit on.
 *
 * A loop box lays a translucent tint over whatever is behind it, and a loop inside a loop lays its own tint over the
 * enclosing one, so the deeper the nesting the further the surface drifts from the canvas colour. A shade that reads on
 * a single wash can therefore fail on a nested loop. These pure helpers estimate the opaque surfaces of every nesting
 * level the presentation supports, so the readable accent shade can be chosen against the worst of them.
 */

import { LOOP_FILL_ALPHA, MAX_LOOP_NESTING_LEVEL, loopTintColor } from './LoopTint';
import { blendOver } from './ThemeColor';

/** Share of its tint a node that belongs to a loop lays over the loop box (mirrors the member node background style). */
export const LOOP_MEMBER_FILL_AMOUNT = 0.1;

/** Share of the secondary accent the member badge (loop icon and parent loop id) lays over its node (mirrors its style). */
export const LOOP_MEMBER_BADGE_AMOUNT = 0.18;

/** The theme accents a loop level may be tinted with; the order decides which level gets which colour. */
export interface LoopTintAccents {
    readonly secondary: string;
    readonly primary: string;
    readonly info: string;
    readonly success: string;
}

/** Candidates for `loopTintColor`, in nesting order. The single place that order is defined. */
export function loopTintCandidates(accents: LoopTintAccents): string[] {
    return [accents.secondary, accents.primary, accents.info, accents.success];
}

/**
 * The surface of each loop nesting level (0 up to the deepest one with its own look) on one base surface: level 0 is the
 * first loop tint over the base, each further level the next tint over the level before.
 */
export function loopStackSurfaces(base: string, accents: LoopTintAccents): string[] {
    const candidates = loopTintCandidates(accents);
    const surfaces: string[] = [];
    let behind = base;
    for (let level = 0; level <= MAX_LOOP_NESTING_LEVEL; level++) {
        behind = blendOver(behind, loopTintColor(candidates, level), LOOP_FILL_ALPHA);
        surfaces.push(behind);
    }
    return surfaces;
}

/**
 * Every surface a loop caption, loop icon or member badge text may sit on, for each base surface: the loop box at each
 * nesting level (caption, icon, header buttons) and the member badge at that level (its fill over a member node, which
 * has its own tint over the loop box).
 */
export function loopTextSurfaces(bases: readonly string[], accents: LoopTintAccents): string[] {
    const candidates = loopTintCandidates(accents);
    const surfaces: string[] = [];
    for (const base of bases) {
        loopStackSurfaces(base, accents).forEach((loopBox, level) => {
            const member = blendOver(loopBox, loopTintColor(candidates, level), LOOP_MEMBER_FILL_AMOUNT);
            surfaces.push(loopBox, blendOver(member, accents.secondary, LOOP_MEMBER_BADGE_AMOUNT));
        });
    }
    return surfaces;
}
