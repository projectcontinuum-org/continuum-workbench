/**
 * Readable accent shades — an accent drawn as text or an icon must reach the text contrast bar on the surfaces it sits
 * on, while the accent itself (borders, fills) stays the Theia colour.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readableAccentOn, surfacesWithTints, worstContrast } from './ReadableAccent';
import { blendOver, contrastRatio, lightnessOf, withLightness } from './ThemeColor';

describe('readableAccentOn', () => {
    it('returns the accent unchanged when it already reaches the bar on every surface', () => {
        assert.equal(readableAccentOn('#ffffff', ['#363c50', '#000000'], 4.5, '#eeeeee'), '#ffffff');
    });

    it('lightens a faint accent on a dark surface, keeping its hue', () => {
        const shade = readableAccentOn('#705697', ['#363c50'], 4.5, '#eeeeee');
        assert.notEqual(shade, '#705697');
        assert.ok(contrastRatio(shade, '#363c50') >= 4.5);
        assert.ok((lightnessOf(shade) ?? 0) > (lightnessOf('#705697') ?? 1));
    });

    it('darkens a pale accent on a light surface', () => {
        const shade = readableAccentOn('#c8c8c8', ['#f5f5f5'], 4.5, '#111111');
        assert.ok(contrastRatio(shade, '#f5f5f5') >= 4.5);
        assert.ok((lightnessOf(shade) ?? 1) < (lightnessOf('#c8c8c8') ?? 0));
    });

    it('must hold on every surface, not only the first', () => {
        const surfaces = ['#ffffff', '#202020'];
        const shade = readableAccentOn('#808080', surfaces, 3, '#ff00ff');
        assert.notEqual(shade, '#ff00ff');
        assert.ok(worstContrast(shade, surfaces) >= 3);
    });

    it('prefers the higher-contrast shade when a lighter and a darker one pass at the same step', () => {
        // Six steps away both #969696 (1.514:1) and #585858 (1.589:1) pass 1.5:1; the darker one has the higher contrast.
        assert.equal(readableAccentOn('#777777', ['#777777'], 1.5, '#abcdef'), '#585858');
    });

    it('uses the fallback when no shade can reach the bar', () => {
        assert.equal(readableAccentOn('#808080', ['#ffffff', '#000000'], 7, '#abcdef'), '#abcdef');
    });

    it('uses the fallback for an unusable accent', () => {
        assert.equal(readableAccentOn('var(--x)', ['#000000'], 4.5, '#abcdef'), '#abcdef');
    });

    it('accepts exactly the minimum ratio', () => {
        const ratio = contrastRatio('#767676', '#ffffff');
        assert.equal(readableAccentOn('#767676', ['#ffffff'], ratio, '#000000'), '#767676');
    });
});

describe('surfacesWithTints', () => {
    it('lists each base plain and washed with each tint', () => {
        const surfaces = surfacesWithTints(['#000000', '#ffffff'], ['#ff0000']);
        assert.equal(surfaces.length, 4);
        assert.equal(surfaces[0], '#000000');
        assert.equal(surfaces[2], '#ffffff');
        assert.notEqual(surfaces[1], '#000000');
    });
});

describe('colour shades', () => {
    it('withLightness keeps the hue and changes the lightness', () => {
        const lighter = withLightness('#705697', 0.8);
        assert.ok(lighter);
        assert.ok(Math.abs((lightnessOf(lighter as string) ?? 0) - 0.8) < 0.02);
    });

    it('withLightness reaches black and white and rejects unusable colours', () => {
        assert.equal(withLightness('#705697', 0), '#000000');
        assert.equal(withLightness('#705697', 1), '#ffffff');
        assert.equal(withLightness('nonsense', 0.5), undefined);
    });

    it('blendOver mixes a share of the tint into the base', () => {
        assert.equal(blendOver('#000000', '#ffffff', 0.5), '#808080');
        assert.equal(blendOver('#000000', '#ffffff', 0), '#000000');
        assert.equal(blendOver('#123456', 'nonsense', 0.5), '#123456');
    });
});
