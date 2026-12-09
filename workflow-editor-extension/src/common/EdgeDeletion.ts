/**
 * Which edges a Delete/Backspace removes besides the selected nodes' own edges: every edge the user selected.
 * Edges attached to a deleted node are removed together with the node by the graph deletion itself; this only adds the
 * explicitly selected ones, so an edge-only selection can be deleted too.
 */
export interface SelectableEdge {
    id?: string;
    selected?: boolean;
}

export function selectedEdgeIds(edges: ReadonlyArray<SelectableEdge>): Set<string> {
    return new Set(edges.filter((edge) => edge.selected && edge.id !== undefined).map((edge) => edge.id as string));
}

export function withoutEdgeIds<E extends SelectableEdge>(edges: ReadonlyArray<E>, ids: ReadonlySet<string>): E[] {
    return ids.size === 0 ? [...edges] : edges.filter((edge) => edge.id === undefined || !ids.has(edge.id));
}

/** True when something (a node or an edge) is selected, i.e. Delete has something to do. */
export function hasDeletableSelection(nodes: ReadonlyArray<{ selected?: boolean }>, edges: ReadonlyArray<SelectableEdge>): boolean {
    return nodes.some((node) => node.selected) || edges.some((edge) => edge.selected);
}

/**
 * The nodes whose results become stale because an edge into them was really removed: the target of every explicitly
 * deleted edge whose two ends both survive the deletion. An edge that vanishes only because one of its nodes was deleted
 * is part of that node's deletion and is not counted here.
 */
export function targetsOfRemovedEdges(
    edges: ReadonlyArray<SelectableEdge & { source: string; target: string }>,
    removedEdgeIds: ReadonlySet<string>,
    deletedNodeIds: ReadonlySet<string>,
): string[] {
    const targets = new Set<string>();
    for (const edge of edges) {
        if (edge.id !== undefined && removedEdgeIds.has(edge.id) && !deletedNodeIds.has(edge.source) && !deletedNodeIds.has(edge.target)) {
            targets.add(edge.target);
        }
    }
    return [...targets];
}

interface ConnectionLike {
    source: string | null;
    target: string | null;
    sourceHandle?: string | null;
    targetHandle?: string | null;
}

const sameConnection = (a: ConnectionLike, b: ConnectionLike) =>
    a.source === b.source && a.target === b.target && (a.sourceHandle ?? null) === (b.sourceHandle ?? null) && (a.targetHandle ?? null) === (b.targetHandle ?? null);

/**
 * The nodes whose earlier results become stale because an edge was really added into them: the target of every new
 * connection that is not already present and ends in a node that existed before the action. New (pasted) nodes have no
 * state, so connections into them need no reset.
 */
export function targetsOfAddedEdges(
    added: ReadonlyArray<ConnectionLike>,
    existingEdges: ReadonlyArray<ConnectionLike>,
    preExistingNodeIds: ReadonlySet<string>,
): string[] {
    const targets = new Set<string>();
    for (const connection of added) {
        if (connection.source && connection.target && preExistingNodeIds.has(connection.target)
            && !existingEdges.some((edge) => sameConnection(edge, connection))) {
            targets.add(connection.target);
        }
    }
    return [...targets];
}
