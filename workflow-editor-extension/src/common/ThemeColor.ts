/**
 * CSS colour parsing and contrast maths for the Theia → MUI palette bridge.
 *
 * Theia colour tokens arrive as free-form strings: `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()`, `hsl()`/`hsla()`,
 * but also `transparent`, empty strings and CSS variable references when a theme is half-defined. MUI's `createTheme`
 * throws on a colour it cannot parse, so every colour is checked here before it reaches the MUI theme.
 */

export interface Rgba {
    /** Red, 0-255. */
    readonly r: number;
    /** Green, 0-255. */
    readonly g: number;
    /** Blue, 0-255. */
    readonly b: number;
    /** Opacity, 0-1. */
    readonly a: number;
}

const HEX_PATTERN = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTION_PATTERN = /^(rgba?|hsla?)\(\s*([^)]*)\)$/i;

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function parseHex(value: string): Rgba | undefined {
    const match = HEX_PATTERN.exec(value);
    if (!match) {
        return undefined;
    }
    const digits = match[1].length <= 4
        ? match[1].split('').map(digit => digit + digit).join('')
        : match[1];
    const channels = [0, 2, 4, 6].map(start => digits.length > start ? parseInt(digits.slice(start, start + 2), 16) : 255);
    return { r: channels[0], g: channels[1], b: channels[2], a: channels[3] / 255 };
}

/** Splits `r, g, b[, a]` or the space syntax `r g b [/ a]` into its parts. */
function splitFunctionArguments(body: string): string[] {
    return body.split(/[\s,/]+/).filter(part => part.length > 0);
}

/** A number or a percentage; a percentage maps onto `scale`. */
function parseComponent(text: string, scale: number): number | undefined {
    const isPercentage = text.endsWith('%');
    const number = Number(isPercentage ? text.slice(0, -1) : text);
    if (!Number.isFinite(number)) {
        return undefined;
    }
    return isPercentage ? (number / 100) * scale : number;
}

function parseAlpha(text: string | undefined): number | undefined {
    if (text === undefined) {
        return 1;
    }
    const alpha = parseComponent(text, 1);
    return alpha === undefined ? undefined : clamp(alpha, 0, 1);
}

function parseRgbFunction(parts: string[]): Rgba | undefined {
    if (parts.length < 3 || parts.length > 4) {
        return undefined;
    }
    const channels = parts.slice(0, 3).map(part => parseComponent(part, 255));
    const alpha = parseAlpha(parts[3]);
    if (channels.some(channel => channel === undefined) || alpha === undefined) {
        return undefined;
    }
    const [r, g, b] = channels.map(channel => Math.round(clamp(channel as number, 0, 255)));
    return { r, g, b, a: alpha };
}

function hueToChannel(p: number, q: number, hueFraction: number): number {
    const t = (hueFraction + 1) % 1;
    if (t < 1 / 6) {
        return p + (q - p) * 6 * t;
    }
    if (t < 1 / 2) {
        return q;
    }
    if (t < 2 / 3) {
        return p + (q - p) * (2 / 3 - t) * 6;
    }
    return p;
}

function parseHslFunction(parts: string[]): Rgba | undefined {
    if (parts.length < 3 || parts.length > 4) {
        return undefined;
    }
    const hue = Number(parts[0].replace(/deg$/i, ''));
    const saturation = parseComponent(parts[1], 1);
    const lightness = parseComponent(parts[2], 1);
    const alpha = parseAlpha(parts[3]);
    if (!Number.isFinite(hue) || saturation === undefined || lightness === undefined || alpha === undefined) {
        return undefined;
    }
    return hslToRgb(hue, saturation, lightness, alpha);
}

/** Hue in degrees (any value), saturation and lightness 0-1 (clamped). */
function hslToRgb(hue: number, saturation: number, lightness: number, alpha: number): Rgba {
    const s = clamp(saturation, 0, 1);
    const l = clamp(lightness, 0, 1);
    const h = (((hue % 360) + 360) % 360) / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const [r, g, b] = [h + 1 / 3, h, h - 1 / 3].map(fraction => Math.round(hueToChannel(p, q, fraction) * 255));
    return { r, g, b, a: alpha };
}

/** Parses a CSS colour string, or returns `undefined` when it is not one of the supported formats. */
export function parseThemeColor(value: string | undefined | null): Rgba | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const text = value.trim();
    if (text.startsWith('#')) {
        return parseHex(text);
    }
    const match = FUNCTION_PATTERN.exec(text);
    if (!match) {
        return undefined;
    }
    const parts = splitFunctionArguments(match[2]);
    return match[1].toLowerCase().startsWith('rgb') ? parseRgbFunction(parts) : parseHslFunction(parts);
}

function toHexByte(channel: number): string {
    return channel.toString(16).padStart(2, '0');
}

function formatColor(color: Rgba): string {
    if (color.a >= 1) {
        return `#${toHexByte(color.r)}${toHexByte(color.g)}${toHexByte(color.b)}`;
    }
    return `rgba(${color.r}, ${color.g}, ${color.b}, ${Math.round(color.a * 1000) / 1000})`;
}

/**
 * Returns the colour as `#rrggbb` (opaque) or `rgba(r, g, b, a)`, or `undefined` when it is unusable: not a colour,
 * a CSS variable reference, or fully transparent (a transparent accent would make a node border or text invisible).
 */
export function normalizeThemeColor(value: string | undefined | null): string | undefined {
    const color = parseThemeColor(value);
    if (!color || color.a <= 0) {
        return undefined;
    }
    return formatColor(color);
}

function linearChannel(channel: number): number {
    const fraction = channel / 255;
    return fraction <= 0.03928 ? fraction / 12.92 : Math.pow((fraction + 0.055) / 1.055, 2.4);
}

function relativeLuminance(color: Rgba): number {
    return 0.2126 * linearChannel(color.r) + 0.7152 * linearChannel(color.g) + 0.0722 * linearChannel(color.b);
}

/** Lays a translucent foreground over an opaque background. */
function compositeOver(foreground: Rgba, background: Rgba): Rgba {
    const mix = (front: number, back: number) => Math.round(front * foreground.a + back * (1 - foreground.a));
    return { r: mix(foreground.r, background.r), g: mix(foreground.g, background.g), b: mix(foreground.b, background.b), a: 1 };
}

/**
 * WCAG contrast ratio (1 to 21) of a foreground colour on a background colour. A translucent foreground is composited
 * over the background first; the background is treated as opaque. Returns 1 (no contrast) when either value is unusable.
 */
export function contrastRatio(foreground: string, background: string): number {
    const front = parseThemeColor(foreground);
    const back = parseThemeColor(background);
    if (!front || !back) {
        return 1;
    }
    const opaqueBack: Rgba = { ...back, a: 1 };
    const visibleFront = front.a < 1 ? compositeOver(front, opaqueBack) : front;
    const lighter = Math.max(relativeLuminance(visibleFront), relativeLuminance(opaqueBack));
    const darker = Math.min(relativeLuminance(visibleFront), relativeLuminance(opaqueBack));
    return (lighter + 0.05) / (darker + 0.05);
}

/** Hue 0-360, saturation and lightness 0-1. */
interface Hsl {
    readonly h: number;
    readonly s: number;
    readonly l: number;
}

function toHsl(color: Rgba): Hsl {
    const r = color.r / 255;
    const g = color.g / 255;
    const b = color.b / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) {
        return { h: 0, s: 0, l };
    }
    const delta = max - min;
    const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    let h: number;
    if (max === r) {
        h = (g - b) / delta + (g < b ? 6 : 0);
    } else if (max === g) {
        h = (b - r) / delta + 2;
    } else {
        h = (r - g) / delta + 4;
    }
    return { h: h * 60, s, l };
}

/**
 * The same hue and saturation at another lightness (0 black, 1 white), as an opaque `#rrggbb`; `undefined` when the
 * colour is unusable. Used to derive a lighter or darker shade of a theme accent.
 */
export function withLightness(value: string, lightness: number): string | undefined {
    const color = parseThemeColor(value);
    if (!color) {
        return undefined;
    }
    const { h, s } = toHsl(color);
    return formatColor(hslToRgb(h, s, lightness, 1));
}

/** The lightness (0-1) of a colour, or `undefined` when it is unusable. */
export function lightnessOf(value: string): number | undefined {
    const color = parseThemeColor(value);
    return color ? toHsl(color).l : undefined;
}

/**
 * Lays `amount` (0-1) of a colour over an opaque base, as `#rrggbb`. Used to estimate the surface a tinted element
 * (a translucent accent wash) really sits on. Returns the base unchanged when either colour is unusable.
 */
export function blendOver(base: string, tint: string, amount: number): string {
    const back = parseThemeColor(base);
    const front = parseThemeColor(tint);
    if (!back || !front) {
        return base;
    }
    const mixed = compositeOver({ ...front, a: clamp(amount, 0, 1) * front.a }, { ...back, a: 1 });
    return formatColor(mixed);
}
