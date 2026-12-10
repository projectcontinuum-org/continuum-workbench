/**
 * What a document keeps as its saved baseline when node definitions were just refreshed from the registry.
 *
 * Rule: a refresh alone never marks the workflow edited and never writes the file. The refreshed nodes become the
 * baseline (what the file is considered to hold) unless the user has real unsaved edits; then nothing is adopted and
 * the refreshed nodes simply travel with those edits into the next save. A later run-cache write stores the baseline,
 * so it may include the refreshed definitions.
 */
export interface BaselineState<W> {
    /** The workflow as last loaded or saved; absent for a document never loaded. */
    original?: W;
    /** The editor's current workflow when it differs from `original`. */
    unsaved?: W;
    /** True when `unsaved` differs from `original` by more than view state (sizes, selection). */
    hasUnsavedEdits: boolean;
}

export interface AdoptedBaseline<W> {
    original: W;
    unsaved?: W;
}

/** The new `{ original, unsaved }` after adopting the refreshed nodes, or `'unchanged'` when the baseline must stay. */
export function adoptRefreshedBaseline<N, W extends { nodes: N[] }>(
    state: BaselineState<W>,
    nodes: N[],
): AdoptedBaseline<W> | 'unchanged' {
    if (!state.original || state.hasUnsavedEdits) {
        return 'unchanged';
    }
    return {
        original: { ...state.original, nodes },
        unsaved: state.unsaved ? { ...state.unsaved, nodes } : undefined,
    };
}
