import type { CssVarsThemeOptions, Theme } from "@mui/material";

/**
 * Options for `experimental_extendTheme` that publish the bridged palette as `--mui-palette-*` whichever colour scheme
 * the CSS-variables provider selects. Passing a finished theme alone puts its palette into the "light" scheme only and
 * rebuilds the "dark" scheme from MUI defaults, so the variables would turn MUI-default as soon as the provider picked
 * "dark" (an OS dark preference or a stored `mui-mode`). The Theia theme, not the provider, decides light or dark here.
 */
export function toCssVarsThemeOptions(theme: Theme): CssVarsThemeOptions {
    return {
        ...theme,
        colorSchemes: {
            light: { palette: theme.palette },
            dark: { palette: theme.palette },
        },
    };
}
