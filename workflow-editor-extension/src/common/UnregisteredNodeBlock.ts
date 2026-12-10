/**
 * Which runs must not start because they would hang on a node type the registry does not know.
 *
 * The platform needs the registry's task queue for every node it executes; a node type that is not registered has
 * none, so a run that has to execute such a node waits and retries instead of failing. A node that is only reused from
 * cached results, or lies outside the run, never needs a queue and is fine. Expired nodes are still registered and are
 * never affected.
 */
import { executionImpact } from './PartialRunScope';
import type { GraphLike } from './LoopTopology';

export interface UnregisteredNodeLike {
    id: string;
    data?: { nodeModel?: string; title?: string } | null;
}

/** The nodes of the workflow whose node type is not registered, in node order. */
export function unregisteredNodes<N extends UnregisteredNodeLike>(nodes: ReadonlyArray<N>, unregistered: ReadonlyArray<string>): N[] {
    const models = new Set(unregistered);
    return nodes.filter((node) => typeof node.data?.nodeModel === 'string' && models.has(node.data.nodeModel));
}

/**
 * The error naming the nodes (title and node type) that must be registered again before the run can start. A complete
 * sentence without a lead-in: the place that shows it says what could not start.
 */
export function unregisteredBlockMessage(nodes: ReadonlyArray<UnregisteredNodeLike>): string {
    const names = nodes.map((node) => {
        const model = node.data?.nodeModel ?? node.id;
        return node.data?.title && node.data.title !== model ? `${node.data.title} (${model})` : model;
    });
    const subject = names.length === 1 ? `${names[0]} is not registered` : `${names.join(', ')} are not registered`;
    return `${subject} and cannot run. Register ${names.length === 1 ? 'it' : 'them'} again, then try again.`;
}

/** A full Run executes every node, so any unregistered node blocks it. Undefined when the run may start. */
export function fullRunBlock(nodes: ReadonlyArray<UnregisteredNodeLike>, unregistered: ReadonlyArray<string>): string | undefined {
    const blocking = unregisteredNodes(nodes, unregistered);
    return blocking.length === 0 ? undefined : unregisteredBlockMessage(blocking);
}

/**
 * A Play executes the target and the ancestors that have no reused result (`executionImpact`, the same rule the
 * canvas uses). It is blocked only when an unregistered node is among those. `reusedNodeIds` are the nodes whose
 * results the request carries.
 */
export function playBlock(
    nodes: ReadonlyArray<UnregisteredNodeLike & { type?: string }>,
    graph: GraphLike,
    targetNodeId: string,
    reusedNodeIds: ReadonlySet<string>,
    unregistered: ReadonlyArray<string>,
): string | undefined {
    if (unregistered.length === 0) {
        return undefined;
    }
    const { executing } = executionImpact(targetNodeId, reusedNodeIds, graph);
    const blocking = unregisteredNodes(nodes, unregistered).filter((node) => executing.has(node.id));
    return blocking.length === 0 ? undefined : unregisteredBlockMessage(blocking);
}
