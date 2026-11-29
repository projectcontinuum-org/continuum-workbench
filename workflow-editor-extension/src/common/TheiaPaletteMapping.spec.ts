/**
 * TheiaPaletteMapping tests — which Theia token feeds which MUI palette role, the fallbacks and the readability guards.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    MIN_BORDER_CONTRAST,
    MIN_TEXT_CONTRAST,
    PALETTE_ROLES,
    ROLE_FALLBACKS,
    ROLE_TOKEN_CHAINS,
    mapTheiaPalette,
    muiModeForThemeType,
    resolveRoleColors,
    type PaletteRole,
    type ThemeColorLookup,
} from './TheiaPaletteMapping';
import { contrastRatio } from './ThemeColor';

/** A lookup that only knows the given tokens. */
function lookupOf(tokens: Record<string, string>): ThemeColorLookup {
    return tokenId => tokens[tokenId];
}

/** A distinct, readable colour for every token of every chain, so a test can single one token out. */
function fullDarkTheme(): Record<string, string> {
    return {
        'focusBorder': '#3794ff',
        'button.background': '#0e639c',
        'button.secondaryBackground': '#8a5cf6',
        'editorWidget.border': '#454545',
        'panel.border': '#505050',
        'editorError.foreground': '#f14c4c',
        'errorForeground': '#f48771',
        'editorWarning.foreground': '#cca700',
        'editorInfo.foreground': '#3794fe',
        'testing.iconPassed': '#73c991',
        'charts.green': '#4ec9b0',
        'editorGutter.addedBackground': '#2ea043',
        'editor.foreground': '#e0e0e0',
        'foreground': '#cccccc',
        'descriptionForeground': '#a0a0a0',
        'disabledForeground': '#707070',
        'contrastBorder': '#6fc3df',
        'list.hoverBackground': '#2a2d2e',
        'editor.background': '#1e1e1e',
        'panel.background': '#252526',
        'editorWidget.background': '#202021',
    };
}

describe('fullDarkTheme test helper', () => {
    it('covers every token of every chain', () => {
        const tokens = fullDarkTheme();
        const known = new Set(PALETTE_ROLES.flatMap(role => ROLE_TOKEN_CHAINS[role]));
        assert.deepEqual([...known].sort(), Object.keys(tokens).sort());
    });
});

describe('mapTheiaPalette resolves each role from the first usable token of its chain', () => {
    for (const role of PALETTE_ROLES) {
        const chain = ROLE_TOKEN_CHAINS[role];
        chain.forEach((tokenId, position) => {
            it(`${role}: token ${position + 1} of ${chain.length} (${tokenId}) wins when the earlier ones are missing`, () => {
                const tokens = fullDarkTheme();
                chain.slice(0, position).forEach(earlier => { tokens[earlier] = 'transparent'; });
                const expected = tokens[tokenId];
                const colors = resolveRoleColors(lookupOf(tokens), 'dark');
                assert.equal(colors[role], expected.toLowerCase());
            });
        });
    }

    it('the first token of the chain beats later ones', () => {
        const tokens = { ...fullDarkTheme(), focusBorder: '#112233', 'button.background': '#445566' };
        assert.equal(mapTheiaPalette(lookupOf(tokens), 'dark').primary.main, '#112233');
    });

    it('queries only the tokens of the table', () => {
        const asked = new Set<string>();
        mapTheiaPalette(tokenId => { asked.add(tokenId); return undefined; }, 'dark');
        const known = new Set(PALETTE_ROLES.flatMap(role => ROLE_TOKEN_CHAINS[role]));
        assert.deepEqual([...asked].sort(), [...known].sort());
    });

    it('nests the roles the way MUI PaletteOptions expects', () => {
        const palette = mapTheiaPalette(lookupOf(fullDarkTheme()), 'dark');
        assert.equal(palette.mode, 'dark');
        assert.equal(palette.background.default, '#1e1e1e');
        assert.equal(palette.background.paper, '#252526');
        assert.equal(palette.text.primary, '#cccccc');
        assert.equal(palette.secondary.main, '#6fc3df');
        assert.equal(palette.divider, '#454545');
        assert.equal(palette.action.hover, '#2a2d2e');
    });
});

describe('mapTheiaPalette falls back when a token has no usable colour', () => {
    const unusable: Array<[string, ThemeColorLookup]> = [
        ['an empty theme', () => undefined],
        ['empty strings', () => ''],
        ['transparent', () => 'transparent'],
        ['css variables', () => 'var(--x)'],
        ['garbage', () => 'not a colour'],
    ];
    for (const mode of ['dark', 'light'] as const) {
        for (const [name, lookup] of unusable) {
            it(`${mode} mode, ${name}: every role gets its documented fallback`, () => {
                const colors = resolveRoleColors(lookup, mode);
                for (const role of PALETTE_ROLES) {
                    assert.equal(colors[role], ROLE_FALLBACKS[mode][role], role);
                }
            });
        }
    }

    it('documented fallbacks are the MUI defaults', () => {
        assert.equal(ROLE_FALLBACKS.dark['primary.main'], '#90caf9');
        assert.equal(ROLE_FALLBACKS.dark['secondary.main'], '#ce93d8');
        assert.equal(ROLE_FALLBACKS.light['primary.main'], '#1976d2');
        assert.equal(ROLE_FALLBACKS.light['text.primary'], 'rgba(0, 0, 0, 0.87)');
        assert.equal(ROLE_FALLBACKS.light['background.default'], '#ffffff');
    });

    it('never leaves a role undefined or empty', () => {
        const palette = mapTheiaPalette(() => undefined, 'light');
        assert.equal(palette.mode, 'light');
        for (const value of JSON.stringify(palette).matchAll(/"([^"]*)"/g)) {
            assert.ok(value[1].length > 0);
        }
        assert.ok(palette.primary.main && palette.background.paper && palette.text.disabled && palette.action.hover);
    });

    it('a role missing from the theme falls back while the others keep the theme colour', () => {
        const tokens = fullDarkTheme();
        delete tokens['editorWarning.foreground'];
        const colors = resolveRoleColors(lookupOf(tokens), 'dark');
        assert.equal(colors['warning.main'], ROLE_FALLBACKS.dark['warning.main']);
        assert.equal(colors['primary.main'], '#3794ff');
    });
});

describe('readability guards', () => {
    it('unreadable text of the first token gives way to the next readable token', () => {
        const tokens = { ...fullDarkTheme(), 'foreground': '#2a2a2a', 'editor.foreground': '#e0e0e0' };
        const colors = resolveRoleColors(lookupOf(tokens), 'dark');
        assert.equal(colors['text.primary'], '#e0e0e0');
    });

    it('text below the minimum contrast in every token falls back', () => {
        const tokens = { ...fullDarkTheme(), 'foreground': '#2a2a2a', 'editor.foreground': '#2b2b2b' };
        const colors = resolveRoleColors(lookupOf(tokens), 'dark');
        assert.equal(colors['text.primary'], ROLE_FALLBACKS.dark['text.primary']);
        assert.ok(contrastRatio(colors['text.primary'], colors['background.default']) >= MIN_TEXT_CONTRAST);
    });

    it('readable text is kept', () => {
        const colors = resolveRoleColors(lookupOf(fullDarkTheme()), 'dark');
        assert.equal(colors['text.primary'], '#cccccc');
    });

    it('a border token equal to the background gives way to the next visible token', () => {
        const tokens = { ...fullDarkTheme(), 'contrastBorder': '#1e1e1e' };
        const colors = resolveRoleColors(lookupOf(tokens), 'dark');
        assert.equal(colors['secondary.main'], '#505050');
    });

    it('when no border token is visible the accent colour is used', () => {
        const tokens = {
            ...fullDarkTheme(),
            'contrastBorder': '#1e1e1e',
            'panel.border': '#1e1e1e',
            'editorWidget.border': '#1e1e1e',
            'button.secondaryBackground': '#1e1e1e',
        };
        const colors = resolveRoleColors(lookupOf(tokens), 'dark');
        assert.equal(colors['secondary.main'], '#3794ff');
    });

    it('when neither a border token nor the accent is visible the border falls back', () => {
        const tokens = {
            ...fullDarkTheme(),
            'contrastBorder': '#1e1e1e',
            'panel.border': '#1e1e1e',
            'editorWidget.border': '#1e1e1e',
            'button.secondaryBackground': '#1e1e1e',
            'focusBorder': '#1e1e1e',
        };
        const colors = resolveRoleColors(lookupOf(tokens), 'dark');
        assert.equal(colors['secondary.main'], ROLE_FALLBACKS.dark['secondary.main']);
    });

    it('a border that is visible against the background is kept', () => {
        const colors = resolveRoleColors(lookupOf(fullDarkTheme()), 'dark');
        assert.equal(colors['secondary.main'], '#6fc3df');
        assert.ok(contrastRatio(colors['secondary.main'], colors['background.default']) >= MIN_BORDER_CONTRAST);
    });

    it('a theme without a high-contrast border uses the panel border', () => {
        const tokens = fullDarkTheme();
        delete tokens['contrastBorder'];
        assert.equal(resolveRoleColors(lookupOf(tokens), 'dark')['secondary.main'], '#505050');
    });

    it('two status roles with the same colour do not both keep it', () => {
        const tokens = { ...fullDarkTheme(), 'editorInfo.foreground': '#f14c4c' };
        const colors = resolveRoleColors(lookupOf(tokens), 'dark');
        assert.equal(colors['error.main'], '#f14c4c');
        assert.equal(colors['info.main'], ROLE_FALLBACKS.dark['info.main']);
    });

    it('status colours stay pairwise distinct when a theme defines one colour for all of them', () => {
        const lookup: ThemeColorLookup = tokenId =>
            /error|warning|info|testing|charts|Gutter/i.test(tokenId) ? '#abcdef' : fullDarkTheme()[tokenId];
        const colors = resolveRoleColors(lookup, 'dark');
        const statuses = (['error.main', 'warning.main', 'success.main', 'info.main'] as PaletteRole[]).map(role => colors[role]);
        assert.equal(new Set(statuses).size, statuses.length);
    });
});

describe('Continuum Dark as read from a running workbench', () => {
    const continuumDark: Record<string, string> = {
        'focusBorder': '#705697',
        'button.background': '#705697',
        'button.secondaryBackground': '#3a3d41',
        'editorWidget.border': '#454545',
        'panel.border': '#705697',
        'editorError.foreground': '#f14c4c',
        'errorForeground': '#f1897f',
        'editorWarning.foreground': '#cca700',
        'editorInfo.foreground': '#59a4f9',
        'testing.iconPassed': '',
        'charts.green': '#89d185',
        'editorGutter.addedBackground': '#487e02',
        'editor.foreground': '#d4d4d4',
        'foreground': '#eee7e7',
        'descriptionForeground': 'rgba(238, 231, 231, 0.7)',
        'disabledForeground': 'rgba(204, 204, 204, 0.5)',
        'contrastBorder': '',
        'list.hoverBackground': '#454a5e',
        'editor.background': '#363c50',
        'panel.background': '#363c50',
        'editorWidget.background': '#252526',
    };

    it('takes the theme accent and keeps the MUI defaults out', () => {
        const palette = mapTheiaPalette(lookupOf(continuumDark), 'dark');
        assert.equal(palette.primary.main, '#705697');
        assert.equal(palette.secondary.main, '#705697');
        assert.equal(palette.background.default, '#363c50');
        assert.equal(palette.text.primary, '#eee7e7');
        assert.equal(palette.success.main, '#89d185');
        const asText = JSON.stringify(palette).toLowerCase();
        assert.ok(!asText.includes('#90caf9') && !asText.includes('#ce93d8'));
    });
});

describe('muiModeForThemeType', () => {
    it('maps dark and high-contrast to dark, light and high-contrast light to light', () => {
        assert.equal(muiModeForThemeType('dark'), 'dark');
        assert.equal(muiModeForThemeType('hc'), 'dark');
        assert.equal(muiModeForThemeType('light'), 'light');
        assert.equal(muiModeForThemeType('hcLight'), 'light');
    });
});

describe('mapTheiaPalette is pure', () => {
    it('returns a deep-equal result for the same input', () => {
        const lookup = lookupOf(fullDarkTheme());
        assert.deepEqual(mapTheiaPalette(lookup, 'dark'), mapTheiaPalette(lookup, 'dark'));
    });

    it('does not mutate the lookup source or the role tables', () => {
        const tokens = fullDarkTheme();
        const tokensBefore = JSON.stringify(tokens);
        const tablesBefore = JSON.stringify([ROLE_TOKEN_CHAINS, ROLE_FALLBACKS]);
        mapTheiaPalette(lookupOf(tokens), 'dark');
        mapTheiaPalette(() => undefined, 'light');
        assert.equal(JSON.stringify(tokens), tokensBefore);
        assert.equal(JSON.stringify([ROLE_TOKEN_CHAINS, ROLE_FALLBACKS]), tablesBefore);
    });

    it('the mode argument decides the fallback set, not the colours of the theme', () => {
        assert.equal(mapTheiaPalette(() => undefined, 'dark').background.default, '#121212');
        assert.equal(mapTheiaPalette(() => undefined, 'light').background.default, '#ffffff');
    });
});
