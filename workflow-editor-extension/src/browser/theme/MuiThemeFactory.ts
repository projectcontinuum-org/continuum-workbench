import { createTheme, Theme, ThemeOptions } from "@mui/material";
import type { MappedPalette } from "../../common/TheiaPaletteMapping";

/**
 * Builds the MUI theme for the active Theia theme from a fixed base (the shared component overrides) and the palette
 * mapped from Theia. Nothing of a previously built theme is carried over, so a colour of the old theme can never
 * survive a theme switch.
 */
export function createMuiTheme(palette: MappedPalette, baseOptions: ThemeOptions): Theme {
    return createTheme({ ...baseOptions, palette });
}
