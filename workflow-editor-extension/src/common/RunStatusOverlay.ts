/**
 * Shows a run's live statuses on the canvas without touching the workflow itself.
 *
 * The statuses are laid over the nodes and edges that are handed to the canvas for display; the stored workflow (what
 * is saved, undone and compared) never sees them, so a run does not make the document dirty or change the saved file.
 * Nodes and edges the run does not mention, and nodes the user reset, are shown as they are.
 */

import { edgeWithoutRunFields, NODE_RUN_FIELDS, withoutRunFields } from './NodeRunData';
import { visibleRun, type EditorRunState } from './EditorRunState';

interface DisplayNode {
    id: string;
    data?: any;
}

interface DisplayEdge {
    id?: string;
    data?: any;
}

/** Fields of a node's data that the platform fills in during a run. */

export function overlayNodes<N extends DisplayNode>(displayNodes: ReadonlyArray<N>, state: EditorRunState): N[] {
    const run = visibleRun(state);
    if (!run?.snapshot) {
        return [...displayNodes];
    }
    const snapshotNodes = new Map(run.snapshot.nodes.map((node) => [node.id, node]));
    const cleared = run.kind === 'ended' ? run.clearedNodeIds : new Set<string>();
    return displayNodes.map((node) => {
        const fromRun = snapshotNodes.get(node.id);
        if (cleared.has(node.id)) {
            // A reset node looks like one that never ran, even if its data still holds fields of an earlier run.
            const data = withoutRunFields(node.data);
            return data === node.data ? node : { ...node, data };
        }
        if (!fromRun) {
            return node;
        }
        const runData: Record<string, unknown> = {};
        for (const field of NODE_RUN_FIELDS) {
            runData[field] = fromRun.data?.[field];
        }
        return { ...node, data: { ...node.data, ...runData } };
    });
}

/**
 * Edge run state follows the nodes the user reset. An edge whose source was reset shows no run state at all (its status
 * comes from the source's result). An edge from a node that keeps its result into a reset node keeps its status, which
 * does not depend on the target, and loses only its animation.
 */
export function overlayEdges<E extends DisplayEdge & { source?: string; target?: string }>(displayEdges: ReadonlyArray<E>, state: EditorRunState): E[] {
    const run = visibleRun(state);
    if (!run?.snapshot) {
        return [...displayEdges];
    }
    const snapshotEdges = new Map(run.snapshot.edges.filter((edge) => edge.id !== undefined).map((edge) => [edge.id as string, edge]));
    const cleared = run.kind === 'ended' ? run.clearedNodeIds : new Set<string>();
    return displayEdges.map((edge) => {
        if (edge.source !== undefined && cleared.has(edge.source)) {
            return edgeWithoutRunFields(edge, true);
        }
        const fromRun = edge.id === undefined ? undefined : snapshotEdges.get(edge.id);
        const shown = fromRun ? { ...edge, data: { ...edge.data, status: fromRun.data?.status } } : edge;
        return edge.target !== undefined && cleared.has(edge.target) ? edgeWithoutRunFields(shown, false) : shown;
    });
}
