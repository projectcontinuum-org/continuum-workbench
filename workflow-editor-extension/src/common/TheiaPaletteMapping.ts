/**
 * Maps Theia colour tokens onto the MUI palette used by the workflow canvas, nodes and dialogs.
 *
 * Theia themes (Continuum Dark/Light, the built-in light/dark and high-contrast themes, any installed theme) define
 * colour tokens; MUI components and the canvas CSS read `--mui-palette-*`. This module is the single place that decides
 * which Theia token feeds which MUI role, so the editor follows the active theme. It is pure: the Theia colour registry
 * is passed in as a lookup function, and the result is a plain object shaped like MUI `PaletteOptions`.
 */

import { loopTextSurfaces } from './LoopStackSurfaces';
import { readableAccentOn, surfacesWithTints } from './ReadableAccent';
import { contrastRatio, normalizeThemeColor } from './ThemeColor';

export type MuiMode = 'light' | 'dark';

/** The theme types Theia reports (`ThemeType` in `@theia/core`). */
export type TheiaThemeType = 'light' | 'dark' | 'hc' | 'hcLight';

/** Returns the colour of a Theia token for the active theme, or `undefined` when the token has no colour. */
export type ThemeColorLookup = (tokenId: string) => string | undefined;

/** Every palette role the bridge fills. Adding a role means adding it here and to both tables below. */
export const PALETTE_ROLES = [
    'primary.main',
    'secondary.main',
    'error.main',
    'warning.main',
    'info.main',
    'success.main',
    'text.primary',
    'text.secondary',
    'text.disabled',
    'divider',
    'action.hover',
    'background.default',
    'background.paper',
] as const;

export type PaletteRole = typeof PALETTE_ROLES[number];

/** Theia tokens per role, most specific first. The first one that holds a usable colour wins. */
export const ROLE_TOKEN_CHAINS: Readonly<Record<PaletteRole, readonly string[]>> = {
    'primary.main': ['focusBorder', 'button.background'],
    'secondary.main': ['contrastBorder', 'panel.border', 'editorWidget.border', 'button.secondaryBackground'],
    'error.main': ['editorError.foreground', 'errorForeground'],
    'warning.main': ['editorWarning.foreground'],
    'info.main': ['editorInfo.foreground'],
    'success.main': ['testing.iconPassed', 'charts.green', 'editorGutter.addedBackground'],
    'text.primary': ['foreground', 'editor.foreground'],
    'text.secondary': ['descriptionForeground'],
    'text.disabled': ['disabledForeground'],
    'divider': ['editorWidget.border', 'panel.border', 'contrastBorder'],
    'action.hover': ['list.hoverBackground'],
    'background.default': ['editor.background', 'panel.background'],
    'background.paper': ['panel.background', 'editorWidget.background'],
};

/** MUI's own defaults, used when a theme defines none of a role's tokens or the guards reject its colour. */
export const ROLE_FALLBACKS: Readonly<Record<MuiMode, Readonly<Record<PaletteRole, string>>>> = {
    dark: {
        'primary.main': '#90caf9',
        'secondary.main': '#ce93d8',
        'error.main': '#f44336',
        'warning.main': '#ffa726',
        'info.main': '#29b6f6',
        'success.main': '#66bb6a',
        'text.primary': '#ffffff',
        'text.secondary': 'rgba(255, 255, 255, 0.7)',
        'text.disabled': 'rgba(255, 255, 255, 0.5)',
        'divider': 'rgba(255, 255, 255, 0.12)',
        'action.hover': 'rgba(255, 255, 255, 0.08)',
        'background.default': '#121212',
        'background.paper': '#121212',
    },
    light: {
        'primary.main': '#1976d2',
        'secondary.main': '#9c27b0',
        'error.main': '#d32f2f',
        'warning.main': '#ed6c02',
        'info.main': '#0288d1',
        'success.main': '#2e7d32',
        'text.primary': 'rgba(0, 0, 0, 0.87)',
        'text.secondary': 'rgba(0, 0, 0, 0.6)',
        'text.disabled': 'rgba(0, 0, 0, 0.38)',
        'divider': 'rgba(0, 0, 0, 0.12)',
        'action.hover': 'rgba(0, 0, 0, 0.04)',
        'background.default': '#ffffff',
        'background.paper': '#ffffff',
    },
};

/** Text must stay readable on the canvas: WCAG AA for normal text. */
export const MIN_TEXT_CONTRAST = 4.5;

/** The node border and control outline must differ visibly from the canvas background. */
export const MIN_BORDER_CONTRAST = 1.5;

/** In a light mode the border bar is higher: the greys light themes give panel borders are barely visible on white. */
export const MIN_LIGHT_BORDER_CONTRAST = 3;

/** Roles that carry a run state; each must keep a colour of its own so states stay distinguishable. */
export const STATUS_ROLES: readonly PaletteRole[] = ['error.main', 'warning.main', 'success.main', 'info.main'];

export type RoleColors = Readonly<Record<PaletteRole, string>>;

/** The palette as plain data, shaped like MUI `PaletteOptions`. */
export interface MappedPalette {
    readonly mode: MuiMode;
    /** `main` is the Theia accent (borders, fills); `readable` is a shade of it for text and icons (`MIN_TEXT_CONTRAST`). */
    readonly primary: { readonly main: string; readonly readable: string };
    readonly secondary: { readonly main: string; readonly readable: string };
    readonly error: { readonly main: string };
    readonly warning: { readonly main: string };
    readonly info: { readonly main: string };
    readonly success: { readonly main: string };
    readonly text: { readonly primary: string; readonly secondary: string; readonly disabled: string };
    readonly divider: string;
    readonly action: { readonly hover: string };
    readonly background: { readonly default: string; readonly paper: string };
}

/** Light and high-contrast-light Theia themes use the light MUI mode; dark and high-contrast the dark one. */
export function muiModeForThemeType(themeType: TheiaThemeType): MuiMode {
    return themeType === 'light' || themeType === 'hcLight' ? 'light' : 'dark';
}

/** Every usable colour of a role's chain, in chain order. */
function usableColors(role: PaletteRole, lookup: ThemeColorLookup): string[] {
    return ROLE_TOKEN_CHAINS[role]
        .map(tokenId => normalizeThemeColor(lookup(tokenId)))
        .filter((color): color is string => color !== undefined);
}

function firstUsable(role: PaletteRole, lookup: ThemeColorLookup, mode: MuiMode): string {
    return usableColors(role, lookup)[0] ?? ROLE_FALLBACKS[mode][role];
}

/**
 * Text must stay readable: the first colour of the chain that reaches the minimum contrast on the canvas background
 * wins, otherwise the mode's default text colour.
 */
function guardedTextPrimary(background: string, lookup: ThemeColorLookup, mode: MuiMode): string {
    const readable = usableColors('text.primary', lookup).find(color => contrastRatio(color, background) >= MIN_TEXT_CONTRAST);
    return readable ?? ROLE_FALLBACKS[mode]['text.primary'];
}

/**
 * Secondary text (captions, unselected tab labels) must reach the same minimum on the canvas and on dialog surfaces; a
 * theme colour that falls short is replaced by the nearest lighter or darker shade of itself.
 */
function guardedTextSecondary(color: string, surfaces: readonly string[], textPrimary: string): string {
    return readableAccentOn(color, surfaces, MIN_TEXT_CONTRAST, textPrimary);
}

/**
 * A node border equal (or nearly equal) to the canvas would vanish. The first colour of the chain that differs visibly
 * wins, then the accent colour, then the mode's default. In a light mode the bar is higher (`MIN_LIGHT_BORDER_CONTRAST`)
 * because the pale greys light themes use for panel borders disappear on a light canvas; a chain colour that falls
 * short is then darkened (same hue) instead of replaced, so the theme's own border colour stays recognisable.
 */
function guardedBorder(lookup: ThemeColorLookup, background: string, mode: MuiMode): string {
    const chain = usableColors('secondary.main', lookup);
    if (mode === 'light') {
        const visible = chain.find(color => contrastRatio(color, background) >= MIN_LIGHT_BORDER_CONTRAST);
        const fallback = ROLE_FALLBACKS[mode]['secondary.main'];
        return visible ?? (chain.length > 0 ? readableAccentOn(chain[0], [background], MIN_LIGHT_BORDER_CONTRAST, fallback) : fallback);
    }
    const candidates = [...chain, ...usableColors('primary.main', lookup).slice(0, 1)];
    return candidates.find(color => contrastRatio(color, background) >= MIN_BORDER_CONTRAST) ?? ROLE_FALLBACKS[mode]['secondary.main'];
}

/**
 * Two status roles must not share one colour. The first role in `STATUS_ROLES` keeps it, every later role with the
 * same colour falls back to its own default.
 */
function distinctStatuses(colors: Readonly<Record<PaletteRole, string>>, mode: MuiMode): Partial<Record<PaletteRole, string>> {
    const taken = new Set<string>();
    const result: Partial<Record<PaletteRole, string>> = {};
    for (const role of STATUS_ROLES) {
        const color = taken.has(colors[role]) ? ROLE_FALLBACKS[mode][role] : colors[role];
        result[role] = color;
        taken.add(color);
    }
    return result;
}

/** Resolves every role to one usable colour, applying the readability guards. */
export function resolveRoleColors(lookup: ThemeColorLookup, mode: MuiMode): RoleColors {
    const chosen = {} as Record<PaletteRole, string>;
    for (const role of PALETTE_ROLES) {
        chosen[role] = firstUsable(role, lookup, mode);
    }
    const background = chosen['background.default'];
    const textPrimary = guardedTextPrimary(background, lookup, mode);
    const textSurfaces = [background, chosen['background.paper']];
    return {
        ...chosen,
        ...distinctStatuses(chosen, mode),
        'text.primary': textPrimary,
        'text.secondary': guardedTextSecondary(chosen['text.secondary'], textSurfaces, textPrimary),
        'secondary.main': guardedBorder(lookup, background, mode),
    };
}

/**
 * Accents drawn as text or icons must read on the canvas and dialog surface and on their translucent washes. The
 * secondary accent also colours loop captions, icons and member badges, so it must read on the loop boxes stacked at
 * the deepest nesting level the canvas shows too (with the member badge fill on top), where the tints add up.
 */
function readableAccent(accent: string, colors: RoleColors, onLoops: boolean): string {
    const bases = [colors['background.default'], colors['background.paper']];
    const tints = [colors['primary.main'], colors['secondary.main'], colors['info.main'], colors['success.main']];
    const loopAccents = {
        secondary: colors['secondary.main'],
        primary: colors['primary.main'],
        info: colors['info.main'],
        success: colors['success.main'],
    };
    const surfaces = [...surfacesWithTints(bases, tints), ...(onLoops ? loopTextSurfaces(bases, loopAccents) : [])];
    return readableAccentOn(accent, surfaces, MIN_TEXT_CONTRAST, colors['text.primary']);
}

function toPaletteOptions(colors: RoleColors, mode: MuiMode): MappedPalette {
    return {
        mode,
        primary: { main: colors['primary.main'], readable: readableAccent(colors['primary.main'], colors, false) },
        secondary: { main: colors['secondary.main'], readable: readableAccent(colors['secondary.main'], colors, true) },
        error: { main: colors['error.main'] },
        warning: { main: colors['warning.main'] },
        info: { main: colors['info.main'] },
        success: { main: colors['success.main'] },
        text: { primary: colors['text.primary'], secondary: colors['text.secondary'], disabled: colors['text.disabled'] },
        divider: colors.divider,
        action: { hover: colors['action.hover'] },
        background: { default: colors['background.default'], paper: colors['background.paper'] },
    };
}

/** Builds the MUI palette for the active Theia theme; `mode` comes from `muiModeForThemeType`. */
export function mapTheiaPalette(lookup: ThemeColorLookup, mode: MuiMode): MappedPalette {
    return toPaletteOptions(resolveRoleColors(lookup, mode), mode);
}
