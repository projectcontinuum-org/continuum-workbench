/**
 * Rules for the format version of a `.cwf` file, against the range of versions this workbench supports.
 *
 * Any version inside the range (both ends inclusive) opens and keeps its own version when saved and sent to the
 * platform. A numeric version outside the range is refused: opening it as another version would let a save silently
 * rewrite the file and drop whatever only its own version understands, and running it would send content to the
 * platform as if it were a format it is not. A refused file is never written to. A file without a `version` predates
 * the field, so it opens normally and gets the default (the newest supported version) with its next save.
 *
 * The range lives in `@continuum/core`; it is passed in so these rules stay pure and testable with any range.
 */
export interface SupportedVersionRange {
    /** The oldest supported format version, inclusive. */
    min: number;
    /** The newest supported format version, inclusive. */
    max: number;
}

/** True when the value is a whole number inside the range. */
export function isSupportedVersion(version: unknown, range: SupportedVersionRange): boolean {
    return typeof version === 'number' && Number.isInteger(version) && version >= range.min && version <= range.max;
}

function describeRange(range: SupportedVersionRange): string {
    return range.min === range.max ? `version ${range.max}` : `versions ${range.min} to ${range.max}`;
}

/**
 * @param fileVersion the `version` property of the parsed file content, whatever it is
 * @param range the format versions this workbench supports
 * @param fileName the file's base name, for the message
 * @returns the reason the file is refused (safe to show as text), or `undefined` when it can be opened
 */
export function unsupportedFileVersionReason(
    fileVersion: unknown,
    range: SupportedVersionRange,
    fileName: string,
): string | undefined {
    if (fileVersion === undefined || isSupportedVersion(fileVersion, range)) {
        return undefined;
    }
    // Anything that is not a number is never echoed: the file content is not trusted.
    const found = typeof fileVersion === 'number' ? `workflow format version ${fileVersion}` : 'an unreadable workflow format version';
    return `Cannot open ${fileName}: it has ${found}, `
        + `but this workbench only supports ${describeRange(range)}. The file was left unchanged.`;
}

/**
 * The version a workflow is held, saved and sent with: its own when it has one, otherwise the default (the newest
 * supported version). A version outside the range never gets here from a file, as such a file is refused.
 */
export function workflowVersionOrDefault(version: unknown, defaultVersion: number): number {
    return typeof version === 'number' ? version : defaultVersion;
}

/** Thrown when a `.cwf` file is in a format version this workbench does not support. */
export class UnsupportedWorkflowVersionError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'UnsupportedWorkflowVersionError';
        // Keeps `instanceof` working when the code is compiled to an ES5 target.
        Object.setPrototypeOf(this, UnsupportedWorkflowVersionError.prototype);
    }
}
