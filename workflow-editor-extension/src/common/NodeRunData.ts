/**
 * The fields of a node's data that a live run fills in and the canvas draws: the status, the stage progress with its
 * message and durations (`nodeProgress`), and a loop's `iterationCount` / `maxIterations`. A node that is reused from
 * an earlier result must look as it did when it ran, so everything but the status travels with the stored result
 * (`pickRunData`) and is put back on the node when the result is shown. Warning and error details are not node data:
 * they are in the node's outputs, which are kept as they are.
 */

export const NODE_RUN_FIELDS = ['status', 'nodeProgress', 'iterationCount', 'maxIterations'] as const;

/** The run fields except the status that a node's data holds (only those that are set). */
export function pickRunData(data: Record<string, any> | null | undefined): Record<string, unknown> {
    const picked: Record<string, unknown> = {};
    for (const field of NODE_RUN_FIELDS) {
        if (field !== 'status' && data?.[field] !== undefined && data[field] !== null) {
            picked[field] = data[field];
        }
    }
    return picked;
}

/** What to add to `data` so it carries every stored run field it lacks; nothing is overwritten. */
export function missingRunData(data: Record<string, any> | null | undefined, stored: Record<string, unknown> | undefined): Record<string, unknown> {
    const missing: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(stored ?? {})) {
        if (data?.[field] === undefined || data[field] === null) {
            missing[field] = value;
        }
    }
    return missing;
}

/**
 * The node data without any run field (status included), so it looks like a node that never ran. Everything else (the
 * definition) is kept as it is. Returns the same object when there was nothing to remove.
 */
export function withoutRunFields<T extends Record<string, any> | null | undefined>(data: T): T {
    if (!data || !NODE_RUN_FIELDS.some((field) => field in data)) {
        return data;
    }
    const rest: Record<string, any> = { ...data };
    for (const field of NODE_RUN_FIELDS) {
        delete rest[field];
    }
    return rest as T;
}

/**
 * The nodes with the run fields removed from the given ones (Reset), leaving every other node and every definition
 * field alone. Returns the same array when nothing changed, so an untouched workflow is not marked as edited.
 */
export function withoutRunFieldsOf<N extends { id: string; data?: Record<string, any> | null }>(nodes: ReadonlyArray<N>, nodeIds: ReadonlySet<string>): ReadonlyArray<N> {
    let changed = false;
    const next = nodes.map((node) => {
        const data = nodeIds.has(node.id) ? withoutRunFields(node.data) : node.data;
        if (data === node.data) {
            return node;
        }
        changed = true;
        return { ...node, data };
    });
    return changed ? next : nodes;
}

/**
 * What a run sets on an edge: `animated` (while data flows into a running target) and `data.status`
 * (DELIVERED / BROKEN, from the source node's result). Both are run state; the rest of an edge is its definition.
 */
interface EdgeRunLike {
    animated?: boolean | null;
    data?: Record<string, any> | null;
    [other: string]: any;
}

/**
 * The edge as it looks when it never ran. `clearStatus` also removes the delivered/broken status; it is set for an edge
 * whose source was reset, because that status comes from the source's result. An edge from a node that still has its
 * result keeps its status (it does not depend on the target) and only loses `animated`. Returns the same object when
 * there was nothing to remove.
 */
export function edgeWithoutRunFields<E extends EdgeRunLike>(edge: E, clearStatus: boolean): E {
    const hasAnimated = 'animated' in edge;
    const hasStatus = clearStatus && !!edge.data && 'status' in edge.data;
    if (!hasAnimated && !hasStatus) {
        return edge;
    }
    const next: Record<string, any> = { ...edge };
    delete next.animated;
    if (hasStatus) {
        const { status: _status, ...rest } = edge.data as Record<string, any>;
        if (Object.keys(rest).length > 0) next.data = rest; else delete next.data;
    }
    return next as E;
}

/**
 * Reset of the given nodes on the edges: an edge whose source is reset loses its whole run state, an edge that only
 * ends in a reset node loses its animation. Same array when nothing changed.
 */
export function withoutRunFieldsOfEdges<E extends EdgeRunLike & { source: string; target: string }>(edges: ReadonlyArray<E>, nodeIds: ReadonlySet<string>): ReadonlyArray<E> {
    let changed = false;
    const next = edges.map((edge) => {
        const cleaned = nodeIds.has(edge.source) ? edgeWithoutRunFields(edge, true)
            : nodeIds.has(edge.target) ? edgeWithoutRunFields(edge, false) : edge;
        changed = changed || cleaned !== edge;
        return cleaned;
    });
    return changed ? next : edges;
}
