/**
 * Text of an error toast for a failed action such as `terminate workflow`.
 *
 * The API service layer already words its errors as `Failed to <action>: <status>` (see `requireOk`), so the prefix is
 * added only when the error does not carry it. Any other error (a network failure, a rejected value) gets the prefix so
 * the toast still says what failed.
 */
export function failureToastText(action: string, error: unknown): string {
    const prefix = `Failed to ${action}`;
    const detail = error instanceof Error ? error.message : String(error);
    return detail.startsWith(prefix) ? detail : `${prefix}: ${detail}`;
}
