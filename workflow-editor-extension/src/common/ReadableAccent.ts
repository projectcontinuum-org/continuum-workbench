/**
 * Readable shades of theme accents.
 *
 * A Theia accent (focus border, panel border) is chosen to be seen as a border or fill, so it can be far too faint when
 * it is used as the colour of text or an icon (a tab label, a text button, a "LOOP" caption). The accent stays as it is
 * for borders and fills; wherever it is drawn as text or an icon, a lighter or darker shade of the same hue is used
 * instead. Pure: colours in, colour out.
 */

import { blendOver, contrastRatio, lightnessOf, withLightness } from './ThemeColor';

/** Lightness step, 0-1, tried in both directions until the colour is readable. */
const LIGHTNESS_STEP = 0.02;

/** How much of a tint colour is laid over the base surface when estimating a tinted element's background. */
export const TINT_SURFACE_AMOUNT = 0.2;

/** The lowest contrast of a colour over every surface it may be drawn on. */
export function worstContrast(color: string, surfaces: readonly string[]): number {
    return surfaces.length === 0 ? 1 : Math.min(...surfaces.map(surface => contrastRatio(color, surface)));
}

/**
 * The accent itself when it already reaches `minRatio` on every surface, otherwise the nearest lighter or darker shade
 * of the same hue that does, otherwise `fallback` (normally the theme foreground). `surfaces` are opaque backgrounds.
 */
export function readableAccentOn(accent: string, surfaces: readonly string[], minRatio: number, fallback: string): string {
    if (worstContrast(accent, surfaces) >= minRatio) {
        return accent;
    }
    const start = lightnessOf(accent);
    if (start === undefined) {
        return fallback;
    }
    const steps = Math.ceil(1 / LIGHTNESS_STEP);
    for (let step = 1; step <= steps; step++) {
        const shades = [start + step * LIGHTNESS_STEP, start - step * LIGHTNESS_STEP]
            .map(lightness => withLightness(accent, lightness))
            .filter((shade): shade is string => shade !== undefined && worstContrast(shade, surfaces) >= minRatio)
            .sort((a, b) => worstContrast(b, surfaces) - worstContrast(a, surfaces));
        if (shades.length > 0) {
            return shades[0];
        }
    }
    return fallback;
}

/**
 * Backgrounds an accent-coloured text or icon may sit on: each base surface plain, and washed with each tint colour
 * (a translucent accent or status wash such as a loop box or a node chip).
 */
export function surfacesWithTints(bases: readonly string[], tints: readonly string[]): string[] {
    const surfaces: string[] = [];
    for (const base of bases) {
        surfaces.push(base, ...tints.map(tint => blendOver(base, tint, TINT_SURFACE_AMOUNT)));
    }
    return surfaces;
}
