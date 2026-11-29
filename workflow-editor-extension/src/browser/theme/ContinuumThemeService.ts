import { ColorRegistry } from "@theia/core/lib/browser/color-registry";
import { ThemeService } from "@theia/core/lib/browser/theming"
import { inject, injectable } from "@theia/core/shared/inversify";
import { MonacoThemingService } from "@theia/monaco/lib/browser/monaco-theming-service";
import { useMUIThemeStore } from "../store/MUIThemeStore";
import { mapTheiaPalette, muiModeForThemeType, type ThemeColorLookup } from "../../common/TheiaPaletteMapping";
import { continuumComponentOverrides } from "./ContinuumComponentOverrides";
import { createMuiTheme } from "./MuiThemeFactory";
import { ThemeType } from "@theia/core/lib/common/theme";
import { ContinuumDarkTheme } from "./ContinuumDarkTheme";
import { ContinuumLightTheme } from "./ContinuumLightTheme";
import * as monaco from '@theia/monaco-editor-core';

@injectable()
export default class ContinuumThemeService {

    private updateScheduled = false;

    constructor(
        @inject(ThemeService)
        protected readonly themeService: ThemeService,
        @inject(MonacoThemingService)
        protected readonly monacoThemeService: MonacoThemingService,
        @inject(ColorRegistry)
        protected readonly colorRegistry: ColorRegistry
    ) {}

    registerAllThemes() {
        this.monacoThemeService.registerParsedTheme(ContinuumLightTheme);
        this.monacoThemeService.registerParsedTheme(ContinuumDarkTheme);

        // Initialize Monaco instance in the store so React components can use Theia's Monaco
        useMUIThemeStore.setState({ monaco: monaco });

        this.updateMUITheme(this.themeService);
        this.themeService.onDidColorThemeChange(() => this.scheduleMUIThemeUpdate());
        this.colorRegistry.onDidChange(() => this.scheduleMUIThemeUpdate());
    }

    /**
     * Rebuilds the MUI theme from the colours of the active Theia theme. Theia announces a theme change before every
     * listener (including the one that switches the Monaco theme the colour registry reads) has run, so the rebuild is
     * deferred to a microtask: by then the registry holds the new theme's colours. Several triggers in one change
     * coalesce into one store write.
     */
    scheduleMUIThemeUpdate() {
        if (this.updateScheduled) {
            return;
        }
        this.updateScheduled = true;
        queueMicrotask(() => {
            this.updateScheduled = false;
            this.updateMUITheme(this.themeService);
        });
    }

    updateMUITheme(themeService: ThemeService) {
        const currentTheme = themeService.getCurrentTheme();
        const themeType = currentTheme.type;
        const monacoThemeName = currentTheme.editorTheme || this.toMonacoThemeName(themeType);
        const lookup: ThemeColorLookup = tokenId => this.colorRegistry.getCurrentColor(tokenId);
        const palette = mapTheiaPalette(lookup, muiModeForThemeType(themeType));

        useMUIThemeStore.setState({
            theme: createMuiTheme(palette, { components: continuumComponentOverrides }),
            monacoTheme: monacoThemeName
        });
    }

    toMonacoThemeName(themeType: ThemeType): string {
        switch(themeType) {
            case "dark":
            case "hc":
                return "continuum-dark";
            case "light":
            case "hcLight":
                return "continuum-light";
        }
    }
}