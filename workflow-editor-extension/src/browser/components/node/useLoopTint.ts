import { loopTintColor } from "../../../common/LoopPresentation";
import { loopTintCandidates } from "../../../common/LoopStackSurfaces";
import { useMUIThemeStore } from "../../store/MUIThemeStore";

/** The tint colour of a loop nesting level, taken from the active theme's accent colours. */
export function useLoopTint(level: number): string {
    const palette = useMUIThemeStore((state) => state.theme.palette);
    return loopTintColor(
        loopTintCandidates({
            secondary: palette.secondary.main,
            primary: palette.primary.main,
            info: palette.info.main,
            success: palette.success.main,
        }),
        level,
    );
}
