import React from 'react';
import { startBackgroundRefresh } from '../../../common/BackgroundRefresh';
import type { NodeDataLike, NodeLike } from '../../../common/NodeDefinitionMerge';
import type WorkflowNodeDefinitionRefresher from '../../service/WorkflowNodeDefinitionRefresher';

export interface BackgroundDefinitionRefreshOptions {
    refresher: WorkflowNodeDefinitionRefresher;
    /** The nodes the editor shows when it mounts; their node types are looked up once, after the first render. */
    initialNodes: ReadonlyArray<NodeLike>;
    /** Merges fetched definitions into the nodes the editor holds when the answer arrives. */
    adoptDefinitions: (definitions: ReadonlyMap<string, NodeDataLike>) => void;
    /** A non-blocking warning for the user (a definition could not be refreshed). */
    onWarning?: (message: string) => void;
}

/**
 * Refreshes the node definitions in the background once the editor has mounted: the saved workflow is already on
 * screen and nothing waits for the lookups. The answer is dropped when the editor has unmounted meanwhile. An editor
 * mounts once per load (a reload remounts it), so this runs once per load.
 */
export function useBackgroundDefinitionRefresh(options: BackgroundDefinitionRefreshOptions): void {
    const latest = React.useRef(options);
    latest.current = options;
    React.useEffect(() => {
        let mounted = true;
        startBackgroundRefresh(latest.current.initialNodes, {
            refresh: (nodes) => latest.current.refresher.refresh(nodes, 'best-effort', 'background'),
            isCurrent: () => mounted,
            apply: (definitions) => latest.current.adoptDefinitions(definitions),
            warn: (message) => latest.current.onWarning?.(message),
            report: (error) => console.error('Unable to refresh the node definitions', error),
        });
        return () => { mounted = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
}
