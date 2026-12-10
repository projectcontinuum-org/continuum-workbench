/**
 * Wording of the notifications around a Play: kept here so the sentences are tested and the widget only shows them.
 */

/** Shown in the settings dialog of a node that holds a result: its settings can only change after a Reset. */
export const RESET_TO_CHANGE_SETTINGS_MESSAGE = 'Reset the node to change settings';

export const RESET_NODE_BUTTON_LABEL = 'Reset node';

/**
 * What the read-only settings dialog of a node offers. The notice and its "Reset node" button are shown only while the
 * node holds a result and no run owns the editor; a node without a result has an editable dialog and nothing to reset.
 */
export function settingsDialogResetOffer(state: { isLocked: boolean; holdsResult: boolean }): { notice?: string; canReset: boolean } {
    const offered = !state.isLocked && state.holdsResult;
    return offered ? { notice: RESET_TO_CHANGE_SETTINGS_MESSAGE, canReset: true } : { canReset: false };
}

export const UNCONFIRMED_RUN_MESSAGE =
    'The platform has not reported the final status of the run yet; its statuses may be out of date. '
    + 'The editor keeps checking; use "Status unknown - unlock" in the run panel to edit now.';

/**
 * A Play that did not start, with the reason: the server turned the start request down, or a check before it refused
 * (a definition could not be refreshed, a node that would have to execute is not registered).
 */
export function playRejectedMessage(reason: string): string {
    return `Could not start the partial run. ${reason}`;
}

/**
 * The reason shown when something unexpected broke while a Run or Play was being prepared or started: the error's own
 * message, or a plain sentence when it has none, so the user is never left with a toast that says nothing.
 */
export function startFailureReason(error: unknown): string {
    const text = error instanceof Error ? error.message : String(error ?? '');
    return text.trim() === '' ? 'An unexpected error occurred.' : text;
}
