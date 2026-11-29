import "@mui/material/styles";

declare module "@mui/material/styles" {
    interface PaletteColor {
        /** A shade of `main` that reads as text or an icon on the theme's surfaces; `main` stays the border/fill accent. */
        readable?: string;
    }

    interface SimplePaletteColorOptions {
        readable?: string;
    }
}
