/**
 * Refreshing node definitions after the workflow is already on screen (open and reload).
 *
 * The editor shows the saved workflow at once; nothing waits for the network. This starts the refresh in the
 * background and, when the answer arrives, hands the fetched definitions over to be merged into the nodes the editor
 * holds *then*, so edits made meanwhile are kept. Failures stay non-blocking warnings. An answer that arrives after the
 * editor it was meant for is gone (closed, or replaced by a reload) is dropped.
 *
 * `startBackgroundRefresh` returns immediately, whatever the network does. The ports keep it free of React and of the
 * browser, so the rule "open does not wait" is tested directly.
 */
import type { NodeDataLike, NodeLike } from './NodeDefinitionMerge';
import { isLookupCancelled, openWarning, RefreshResult } from './NodeDefinitionRefresh';

/** Shown when the refresh itself broke in an unexpected way; the workflow keeps its saved definitions. */
export const REFRESH_BROKE_MESSAGE = 'The node definitions could not be refreshed; the saved ones are used.';

export interface BackgroundRefreshPorts<N extends NodeLike> {
    /** Looks the definitions of the nodes up (best effort). */
    refresh(nodes: ReadonlyArray<N>): Promise<RefreshResult<N>>;
    /** False once the editor the refresh was started for is gone; its answer is then dropped. */
    isCurrent(): boolean;
    /** Merges the fetched definitions into the nodes the editor holds now (and tells the document, without editing it). */
    apply(definitions: ReadonlyMap<string, NodeDataLike>): void;
    /** A non-blocking warning for the user. */
    warn(message: string): void;
    /** Where an unexpected error goes (the console); optional. */
    report?(error: unknown): void;
}

/** Starts the refresh and returns at once. The outcome reaches the ports when the lookups are answered. */
export function startBackgroundRefresh<N extends NodeLike>(nodes: ReadonlyArray<N>, ports: BackgroundRefreshPorts<N>): void {
    void settleBackgroundRefresh(nodes, ports);
}

async function settleBackgroundRefresh<N extends NodeLike>(nodes: ReadonlyArray<N>, ports: BackgroundRefreshPorts<N>): Promise<void> {
    try {
        const result = await ports.refresh(nodes);
        if (!ports.isCurrent()) {
            return;
        }
        if (result.definitions.size > 0) {
            ports.apply(result.definitions);
        }
        const warning = openWarning(result.failures);
        if (warning) {
            ports.warn(warning);
        }
    } catch (error) {
        // A cancelled lookup means the editor was closed: nobody is left to tell.
        if (isLookupCancelled(error) || !ports.isCurrent()) {
            return;
        }
        ports.report?.(error);
        ports.warn(REFRESH_BROKE_MESSAGE);
    }
}
