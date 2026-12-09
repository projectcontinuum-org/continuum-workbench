/**
 * What a reload from disk does once its definition lookups have finished, since the editor may have moved on meanwhile.
 *
 * - `drop`: a newer reload started; that one reconciles the file, so this one just stops.
 * - `rerun`: the user edited, or the editor saved the file itself, while the lookups ran. Replacing the editor now
 *   would discard work or show an older text, and the disk change must not be lost silently, so the reload runs again:
 *   it then takes the normal path (the "changed on disk" prompt when there are unsaved edits, or nothing to do when the
 *   file now equals what the editor holds).
 * - `apply`: nothing changed in the meantime.
 */
export interface ReloadAfterLookup {
    /** The generation this reload took before waiting. */
    generation: number;
    /** The newest generation now. */
    currentGeneration: number;
    /** True when the editor has unsaved edits now. */
    hasUnsavedEdits: boolean;
    /** The text the editor considered in sync with the file before and after the wait. */
    syncedBefore: string | undefined;
    syncedAfter: string | undefined;
}

export type ReloadAfterLookupDecision = 'apply' | 'drop' | 'rerun';

export function decideAfterLookup(state: ReloadAfterLookup): ReloadAfterLookupDecision {
    if (state.generation !== state.currentGeneration) {
        return 'drop';
    }
    if (state.hasUnsavedEdits || state.syncedBefore !== state.syncedAfter) {
        return 'rerun';
    }
    return 'apply';
}
