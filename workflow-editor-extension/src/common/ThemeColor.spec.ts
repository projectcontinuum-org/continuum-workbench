/**
 * ThemeColor tests — colour parsing, normalisation and contrast maths used by the Theia → MUI palette bridge.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, normalizeThemeColor, parseThemeColor } from './ThemeColor';

describe('normalizeThemeColor accepts the colour formats Theia emits', () => {
    it('short hex', () => {
        assert.equal(normalizeThemeColor('#fff'), '#ffffff');
        assert.equal(normalizeThemeColor('#09F'), '#0099ff');
    });

    it('long hex, any case', () => {
        assert.equal(normalizeThemeColor('#3794FF'), '#3794ff');
    });

    it('hex with alpha keeps the opacity', () => {
        assert.equal(normalizeThemeColor('#ffffff80'), 'rgba(255, 255, 255, 0.502)');
        assert.equal(normalizeThemeColor('#ffff'), '#ffffff');
        assert.equal(normalizeThemeColor('#f008'), 'rgba(255, 0, 0, 0.533)');
    });

    it('rgb and rgba, comma and space syntax', () => {
        assert.equal(normalizeThemeColor('rgb(55, 148, 255)'), '#3794ff');
        assert.equal(normalizeThemeColor('rgba(0, 0, 0, 0.5)'), 'rgba(0, 0, 0, 0.5)');
        assert.equal(normalizeThemeColor('rgb(0 128 255 / 50%)'), 'rgba(0, 128, 255, 0.5)');
    });

    it('hsl and hsla', () => {
        assert.equal(normalizeThemeColor('hsl(0, 100%, 50%)'), '#ff0000');
        assert.equal(normalizeThemeColor('hsl(120, 100%, 25%)'), '#008000');
        assert.equal(normalizeThemeColor('hsla(240, 100%, 50%, 0.25)'), 'rgba(0, 0, 255, 0.25)');
    });

    it('trims surrounding whitespace', () => {
        assert.equal(normalizeThemeColor('  #000000  '), '#000000');
    });
});

describe('normalizeThemeColor rejects unusable values', () => {
    const rejected: Array<[string, string | undefined | null]> = [
        ['undefined', undefined],
        ['null', null],
        ['empty string', ''],
        ['blank string', '   '],
        ['transparent keyword', 'transparent'],
        ['fully transparent rgba', 'rgba(0, 0, 0, 0)'],
        ['fully transparent hex', '#00000000'],
        ['fully transparent hsla', 'hsla(10, 50%, 50%, 0)'],
        ['css variable', 'var(--theia-focusBorder)'],
        ['named colour', 'red'],
        ['garbage', 'not a colour'],
        ['bad hex length', '#12345'],
        ['bad hex digits', '#gggggg'],
        ['rgb with two channels', 'rgb(1, 2)'],
        ['rgb with letters', 'rgb(a, b, c)'],
        ['unterminated function', 'rgb(1, 2, 3'],
    ];
    for (const [name, value] of rejected) {
        it(name, () => {
            assert.equal(normalizeThemeColor(value), undefined);
        });
    }
});

describe('parseThemeColor', () => {
    it('clamps out-of-range channels instead of throwing', () => {
        assert.deepEqual(parseThemeColor('rgb(300, -5, 10)'), { r: 255, g: 0, b: 10, a: 1 });
    });
});

describe('contrastRatio', () => {
    it('is 21 for black on white and 1 for identical colours', () => {
        assert.equal(Math.round(contrastRatio('#000000', '#ffffff') * 100) / 100, 21);
        assert.equal(contrastRatio('#123456', '#123456'), 1);
    });

    it('is symmetric in luminance order', () => {
        assert.equal(contrastRatio('#ffffff', '#000000'), contrastRatio('#000000', '#ffffff'));
    });

    it('composites a translucent foreground over the background', () => {
        const solid = contrastRatio('#ffffff', '#000000');
        const half = contrastRatio('rgba(255, 255, 255, 0.5)', '#000000');
        assert.ok(half < solid);
        assert.ok(half > 1);
    });

    it('returns 1 when a colour cannot be parsed', () => {
        assert.equal(contrastRatio('var(--x)', '#000000'), 1);
        assert.equal(contrastRatio('#ffffff', ''), 1);
    });
});
