/**
 * What an open workflow tab does when the file it shows is reported as changed on disk.
 *
 * The order of the checks matters and is the reason this is a pure function with its own specs:
 *  1. A blank file is our own save or a file being replaced: ignore it.
 *  2. Text equal to what the editor already has means the file is back in sync, so an earlier refusal no longer applies.
 *     This must come before the refused-text check, or a file restored to the editor's text would leave saving blocked.
 *  3. Text equal to the one already refused is the same event again: ignore it, so the error is not repeated.
 *  4. Otherwise the outcome of parsing the new text decides.
 */

/** How the new file text parsed. `unsupported` is a readable file in a format version this workbench does not support. */
export type ParseOutcome = 'ok' | 'unsupported' | 'unreadable';

export type ReloadDecision =
    /** Do nothing: blank file, an already reported refused text, or text still being written. */
    | 'ignore'
    /** The file is back to the editor's own text: end the refusal, change nothing else. */
    | 'clear-refusal'
    /** The file is unsupported and nothing is loaded: show the refusal in place of the editor and block saving. */
    | 'refuse-open'
    /** The file turned unsupported while a workflow is shown: keep the workflow, block saving, tell the user. */
    | 'refuse-keep'
    /** The file is readable: end any refusal and reload it (asking first when there are unsaved edits). */
    | 'load';

export interface ReloadInput {
    /** The file text as read from disk. */
    content: string;
    /** The text the editor last read or wrote, if any. */
    syncedContent: string | undefined;
    /** The unsupported text already reported, if any. */
    refusedContent: string | undefined;
    /** Whether a workflow is currently loaded in the tab. */
    hasWorkflow: boolean;
    parseOutcome: ParseOutcome;
}

export function decideReload(input: ReloadInput): ReloadDecision {
    const { content, syncedContent, refusedContent, hasWorkflow, parseOutcome } = input;
    if (!content.trim()) {
        return 'ignore';
    }
    if (content === syncedContent) {
        return 'clear-refusal';
    }
    if (content === refusedContent) {
        return 'ignore';
    }
    switch (parseOutcome) {
        case 'ok':
            return 'load';
        case 'unsupported':
            return hasWorkflow ? 'refuse-keep' : 'refuse-open';
        default:
            // Still being written: the change event for the rest of the write reloads it
            return 'ignore';
    }
}
