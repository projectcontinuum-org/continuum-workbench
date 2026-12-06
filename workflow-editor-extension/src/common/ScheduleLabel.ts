/**
 * The label of a schedule: what the author calls it and what the Runs tree shows as the group name.
 * The platform accepts any text; the workbench keeps the original rule of letters and digits only (a generated
 * default such as `GreenOtter37` is valid), so labels stay short, readable and free of separators.
 */

/** The label with everything but ASCII letters and digits removed. */
export function sanitizeScheduleLabel(raw: string): string {
    return raw.replace(/[^A-Za-z0-9]/g, '');
}

/** A label is valid when at least one letter or digit remains after sanitizing. */
export function isValidScheduleLabel(raw: string): boolean {
    return sanitizeScheduleLabel(raw).length > 0;
}
