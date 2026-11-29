import type { Components, Theme } from "@mui/material";
import "./PaletteAugmentation";

type AccentName = 'primary' | 'secondary';

/**
 * The colour MUI components draw as text or an icon for an accent. The Theia accent (`main`) is a border/fill colour and
 * can be far too faint as text, so these colours use its readable shade; borders, indicators and fills keep `main`.
 */
function accentText(theme: Omit<Theme, 'components'>, accent: AccentName): string {
    return theme.palette[accent].readable ?? theme.palette[accent].main;
}

/** Style-override callbacks that recolour the text/icon of one accent-coloured variant. */
function accentTextOverride(accent: AccentName) {
    return ({ theme }: { theme: Omit<Theme, 'components'> }) => ({ color: accentText(theme, accent) });
}

function selectedAccentTextOverride(accent: AccentName, selector: string) {
    return ({ theme }: { theme: Omit<Theme, 'components'> }) => ({ [selector]: { color: accentText(theme, accent) } });
}

/**
 * Component-level MUI style overrides shared by every theme the bridge builds. They are written as callbacks over the
 * theme so they pick up the Theia-derived palette instead of fixing a colour.
 */
export const continuumComponentOverrides: Components<Omit<Theme, 'components'>> = {
    MuiButton: {
        styleOverrides: {
            textPrimary: accentTextOverride('primary'),
            textSecondary: accentTextOverride('secondary'),
            outlinedPrimary: accentTextOverride('primary'),
            outlinedSecondary: accentTextOverride('secondary'),
        },
    },
    MuiIconButton: {
        styleOverrides: {
            colorPrimary: accentTextOverride('primary'),
            colorSecondary: accentTextOverride('secondary'),
        },
    },
    MuiTab: {
        styleOverrides: {
            textColorPrimary: selectedAccentTextOverride('primary', '&.Mui-selected'),
            textColorSecondary: selectedAccentTextOverride('secondary', '&.Mui-selected'),
        },
    },
    MuiCheckbox: {
        styleOverrides: {
            colorPrimary: selectedAccentTextOverride('primary', '&.Mui-checked, &.MuiCheckbox-indeterminate'),
            colorSecondary: selectedAccentTextOverride('secondary', '&.Mui-checked, &.MuiCheckbox-indeterminate'),
        },
    },
    MuiRadio: {
        styleOverrides: {
            colorPrimary: selectedAccentTextOverride('primary', '&.Mui-checked'),
            colorSecondary: selectedAccentTextOverride('secondary', '&.Mui-checked'),
        },
    },
    MuiCircularProgress: {
        styleOverrides: {
            colorPrimary: accentTextOverride('primary'),
            colorSecondary: accentTextOverride('secondary'),
        },
    },
    MuiLink: {
        styleOverrides: {
            root: ({ ownerState, theme }) => ({
                ...(ownerState.color === 'primary' && { color: accentText(theme, 'primary') }),
            }),
        },
    },
    MuiFormLabel: {
        styleOverrides: {
            root: ({ ownerState, theme }) => ({
                ...(ownerState.color === 'primary' && { '&.Mui-focused': { color: accentText(theme, 'primary') } }),
            }),
        },
    },
    MuiAlert: {
        styleOverrides: {
            root: ({ ownerState, theme }) => ({
                ...(ownerState.severity === 'info' && {
                    backgroundColor: theme.palette.info.main,
                }),
            }),
        },
    },
    MuiCard: {
        styleOverrides: {
            root: ({ theme }) => ({
                border: '1px solid',
                borderColor: theme.palette.divider,
                boxShadow: 'none',
            }),
        },
    },
};
