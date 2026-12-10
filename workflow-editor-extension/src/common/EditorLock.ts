/**
 * The one rule for "the editor refuses edits right now", shared by the widget and the editor component so both ask
 * the same question. The editor is locked when the workflow is marked active (an existing, persisted flag) or while a
 * Play run owns it (transient, never saved).
 */

import { isRunLocked, type EditorRunState } from './EditorRunState';

/** Shown whenever an action is refused because of the lock. */
export const LOCKED_ACTION_MESSAGE = 'The editor is locked while a run is active. Stop the run to edit the workflow.';

export function isEditorLocked(input: { activeWorkflow: boolean | undefined; runState: EditorRunState }): boolean {
    return !!input.activeWorkflow || isRunLocked(input.runState);
}

/** The refusal to show for an action attempted now, or undefined when the action is allowed. */
export function lockRefusal(locked: boolean): string | undefined {
    return locked ? LOCKED_ACTION_MESSAGE : undefined;
}

/** Runs `action` unless locked; returns whether it ran. `onRefused` receives the message to tell the user. */
export function runUnlessLocked(locked: boolean, action: () => void, onRefused?: (message: string) => void): boolean {
    const refusal = lockRefusal(locked);
    if (refusal) {
        onRefused?.(refusal);
        return false;
    }
    action();
    return true;
}
