/**
 * Readability of accents and secondary text in the mapped palette, for the themes the workbench ships.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    MIN_LIGHT_BORDER_CONTRAST,
    MIN_TEXT_CONTRAST,
    mapTheiaPalette,
    type MappedPalette,
    type MuiMode,
    type ThemeColorLookup,
} from './TheiaPaletteMapping';
import { loopTextSurfaces } from './LoopStackSurfaces';
import { blendOver, contrastRatio, lightnessOf } from './ThemeColor';

function lookupOf(tokens: Record<string, string>): ThemeColorLookup {
    return tokenId => tokens[tokenId];
}

const continuumDark: Record<string, string> = {
    'focusBorder': '#705697',
    'button.background': '#705697',
    'editorWidget.border': '#454545',
    'panel.border': '#705697',
    'editorError.foreground': '#f14c4c',
    'editorWarning.foreground': '#cca700',
    'editorInfo.foreground': '#59a4f9',
    'charts.green': '#89d185',
    'editor.foreground': '#d4d4d4',
    'foreground': '#eee7e7',
    'descriptionForeground': 'rgba(238, 231, 231, 0.7)',
    'disabledForeground': 'rgba(204, 204, 204, 0.5)',
    'editor.background': '#363c50',
    'panel.background': '#363c50',
};

const continuumLight: Record<string, string> = {
    'focusBorder': '#9769dc',
    'button.background': '#9769dc',
    'editorWidget.border': '#c8c8c8',
    'panel.border': '#c8c8c8',
    'editorError.foreground': '#e51400',
    'editorWarning.foreground': '#bf8803',
    'editorInfo.foreground': '#0063d3',
    'charts.green': '#388a34',
    'foreground': '#616161',
    'descriptionForeground': '#717171',
    'editor.background': '#f5f5f5',
    'panel.background': '#f5f5f5',
};

const lightTheia: Record<string, string> = {
    'focusBorder': '#0090f1',
    'button.background': '#007acc',
    'editorWidget.border': '#c8c8c8',
    'panel.border': '#c8c8c8',
    'editorError.foreground': '#e51400',
    'editorWarning.foreground': '#bf8803',
    'editorInfo.foreground': '#1a85ff',
    'charts.green': '#388a34',
    'foreground': '#616161',
    'descriptionForeground': '#717171',
    'editor.background': '#ffffff',
    'panel.background': '#f3f3f3',
};

const darkTheia: Record<string, string> = {
    'focusBorder': '#007fd4',
    'button.background': '#0e639c',
    'editorWidget.border': '#454545',
    'panel.border': '#808080',
    'editorError.foreground': '#f14c4c',
    'editorWarning.foreground': '#cca700',
    'editorInfo.foreground': '#3794ff',
    'charts.green': '#89d185',
    'foreground': '#cccccc',
    'descriptionForeground': 'rgba(204, 204, 204, 0.7)',
    'editor.background': '#1e1e1e',
    'panel.background': '#1e1e1e',
};

const highContrast: Record<string, string> = {
    'focusBorder': '#f38518',
    'contrastBorder': '#6fc3df',
    'editorError.foreground': '#f48771',
    'editorWarning.foreground': '#ffd370',
    'editorInfo.foreground': '#75beff',
    'charts.green': '#89d185',
    'foreground': '#ffffff',
    'descriptionForeground': '#ffffff',
    'editor.background': '#000000',
    'panel.background': '#000000',
};

const highContrastLight: Record<string, string> = {
    'focusBorder': '#006bb3',
    'contrastBorder': '#0f4a85',
    'editorError.foreground': '#b5200d',
    'editorWarning.foreground': '#895503',
    'editorInfo.foreground': '#1a5cb0',
    'charts.green': '#374e06',
    'foreground': '#292929',
    'descriptionForeground': '#292929',
    'editor.background': '#ffffff',
    'panel.background': '#ffffff',
};

const THEMES: ReadonlyArray<readonly [string, Record<string, string>, MuiMode]> = [
    ['Continuum Dark', continuumDark, 'dark'],
    ['Continuum Light', continuumLight, 'light'],
    ['Light (Theia)', lightTheia, 'light'],
    ['Dark (Theia)', darkTheia, 'dark'],
    ['High Contrast', highContrast, 'dark'],
    ['High Contrast Light', highContrastLight, 'light'],
];

function surfacesOf(palette: MappedPalette): string[] {
    return [palette.background.default, palette.background.paper];
}

describe('contrast bars', () => {
    it('are pinned to the WCAG text bar and the light-theme border bar', () => {
        assert.equal(MIN_TEXT_CONTRAST, 4.5);
        assert.equal(MIN_LIGHT_BORDER_CONTRAST, 3);
    });
});

describe('accent text and icon colours', () => {
    for (const [name, tokens, mode] of THEMES) {
        const palette = mapTheiaPalette(lookupOf(tokens), mode);

        it(`${name}: readable accents reach 4.5:1 on the canvas, dialog surface and tinted washes`, () => {
            const tints = [palette.primary.main, palette.secondary.main, palette.info.main, palette.success.main];
            for (const surface of surfacesOf(palette)) {
                for (const accent of [palette.primary.readable, palette.secondary.readable]) {
                    assert.ok(contrastRatio(accent, surface) >= 4.5, `${accent} on ${surface}`);
                    for (const tint of tints) {
                        const washed = blendOver(surface, tint, 0.2);
                        assert.ok(contrastRatio(accent, washed) >= 4.5, `${accent} on ${washed}`);
                    }
                }
            }
        });

        it(`${name}: the secondary readable accent reaches 4.5:1 on every stacked loop level, the member node and the member badge`, () => {
            const accents = {
                secondary: palette.secondary.main,
                primary: palette.primary.main,
                info: palette.info.main,
                success: palette.success.main,
            };
            for (const surface of loopTextSurfaces(surfacesOf(palette), accents)) {
                assert.ok(contrastRatio(palette.secondary.readable, surface) >= 4.5, `${palette.secondary.readable} on ${surface}`);
            }
        });

        it(`${name}: secondary text reaches 4.5:1 on both surfaces`, () => {
            for (const surface of surfacesOf(palette)) {
                assert.ok(contrastRatio(palette.text.secondary, surface) >= 4.5, `${palette.text.secondary} on ${surface}`);
            }
        });
    }

    it('Continuum Dark keeps the Theia accent for borders and fills', () => {
        const palette = mapTheiaPalette(lookupOf(continuumDark), 'dark');
        assert.equal(palette.primary.main, '#705697');
        assert.equal(palette.secondary.main, '#705697');
        assert.notEqual(palette.primary.readable, palette.primary.main);
    });

    it('an accent that is already readable is its own readable shade', () => {
        const palette = mapTheiaPalette(lookupOf({ ...highContrast, contrastBorder: '#ffffff' }), 'dark');
        assert.equal(palette.secondary.main, '#ffffff');
        assert.equal(palette.secondary.readable, '#ffffff');
    });
});

describe('light themes border contrast', () => {
    for (const [name, tokens, mode] of THEMES.filter(([, , m]) => m === 'light')) {
        it(`${name}: the secondary (border) colour reaches 3:1 on the canvas`, () => {
            const palette = mapTheiaPalette(lookupOf(tokens), mode);
            assert.ok(contrastRatio(palette.secondary.main, palette.background.default) >= 3);
        });
    }

    it('a pale grey border is darkened, not replaced by the MUI default', () => {
        const palette = mapTheiaPalette(lookupOf(continuumLight), 'light');
        assert.notEqual(palette.secondary.main, '#c8c8c8');
        assert.notEqual(palette.secondary.main, '#9c27b0');
        assert.ok((lightnessOf(palette.secondary.main) ?? 1) < (lightnessOf('#c8c8c8') ?? 0));
    });

    it('dark modes keep their border colours', () => {
        assert.equal(mapTheiaPalette(lookupOf(darkTheia), 'dark').secondary.main, '#808080');
        assert.equal(mapTheiaPalette(lookupOf(continuumDark), 'dark').secondary.main, '#705697');
    });
});
