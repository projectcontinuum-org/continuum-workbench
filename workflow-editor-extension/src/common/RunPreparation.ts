/**
 * Finishing the preparation of a run: what a start is built from once the node definitions have been looked up.
 *
 * The lookups take a moment (up to the timeout per node type) and the user can keep editing meanwhile. Three rules keep
 * a start honest about that:
 *
 * - The fetched definitions are applied to the nodes as they are when the lookups come back, not to the nodes as they
 *   were when the Run/Play was clicked, so edits made while waiting (properties, titles, positions, added or removed
 *   nodes) are neither overwritten nor resurrected.
 * - The nodes and the edges of the start come from that same moment, so the platform is never sent nodes from one
 *   moment and edges from another.
 * - Every node type in the graph at that moment must have been looked up; otherwise the start is refused and the user
 *   tries again (the next attempt looks the new type up).
 */
import { applyDefinitions, NodeLike } from './NodeDefinitionMerge';
import { distinctNodeModels, RefreshResult, runBlockedMessage, unregisteredModels } from './NodeDefinitionRefresh';

/**
 * Why a start is refused when nodes of a type the lookups did not cover appeared while it waited. The place that shows
 * it adds what could not start ("Could not start the workflow. ...").
 */
export const WORKFLOW_CHANGED_WHILE_PREPARING_MESSAGE = 'The workflow changed while it was being prepared. Try again.';

/** The graph as the editor holds it at one moment. */
export interface EditorGraph<N extends NodeLike, E> {
    nodes: ReadonlyArray<N>;
    edges: ReadonlyArray<E>;
}

/** What a run starts from: one graph and the node types that are not registered (they cannot run). */
export interface PreparedRun<N extends NodeLike, E> extends EditorGraph<N, E> {
    unregistered: string[];
    /** True when the definitions changed some node, so the owner has to put the refreshed nodes into the editor. */
    definitionsChanged: boolean;
}

/** Why the start must not go ahead, in a form that is safe to show. */
export interface PreparationRefused {
    error: string;
}

export type Preparation<N extends NodeLike, E> = PreparedRun<N, E> | PreparationRefused;

export function isRefused<N extends NodeLike, E>(preparation: Preparation<N, E>): preparation is PreparationRefused {
    return 'error' in preparation;
}

/**
 * Builds what the start is made of from the editor's graph *at the time the lookups returned* and their outcome. A
 * refused lookup (server unreachable, timed out, or refusing) refuses the start and nothing of it is applied. So does a
 * graph that, meanwhile, gained a node of a type the lookups never asked about: that node would be started with
 * whatever definition it carries and without the check that its type is registered. Moving, editing, removing nodes or
 * adding more nodes of types that were looked up does not matter.
 */
export function completePreparation<N extends NodeLike, E>(
    latest: EditorGraph<N, E>,
    result: Pick<RefreshResult<N>, 'ok' | 'failures' | 'definitions' | 'lookedUpModels'>,
): Preparation<N, E> {
    if (!result.ok) {
        return { error: runBlockedMessage(result.failures) };
    }
    const lookedUp = new Set(result.lookedUpModels);
    if (distinctNodeModels(latest.nodes).some((model) => !lookedUp.has(model))) {
        return { error: WORKFLOW_CHANGED_WHILE_PREPARING_MESSAGE };
    }
    const nodes = applyDefinitions(latest.nodes, result.definitions);
    return {
        nodes,
        edges: latest.edges,
        unregistered: unregisteredModels(result.failures),
        definitionsChanged: nodes !== latest.nodes,
    };
}
