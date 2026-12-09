/**
 * "Has this node's definition, together with everything upstream of it, changed?" as one comparable string.
 *
 * A result computed earlier in the editor session may be reused by a later partial run only while the node and every
 * node feeding it are defined exactly as they were when the result was produced. The fingerprint covers the parts of a
 * node that decide what it computes (model, properties, retry options, port ids, parent loop, incoming connections) and,
 * transitively, the fingerprints of its sources. It is a whitelist: position, selection, size, collapsed state and any
 * run status are not part of it, so moving a node or looking at a result never invalidates a cached result.
 */

import type { EdgeLike, NodeLike } from './LoopTopology';

/** The node fields that take part in the fingerprint; everything else on a node is ignored. */
export interface FingerprintNodeLike extends Omit<NodeLike, 'data'> {
    data?: {
        collapsed?: boolean | null;
        nodeModel?: string;
        properties?: unknown;
        retryOptions?: unknown;
        inputs?: Record<string, unknown> | null;
        outputs?: Record<string, unknown> | null;
    } | null;
}

export interface FingerprintGraph {
    nodes: ReadonlyArray<FingerprintNodeLike>;
    edges: ReadonlyArray<EdgeLike>;
}

/** JSON with object keys sorted, so equal values always give equal text. `undefined` members are dropped like JSON does. */
export function stableStringify(value: unknown): string {
    if (value === undefined) {
        return 'null';
    }
    if (value === null || typeof value !== 'object') {
        return JSON.stringify(value) ?? 'null';
    }
    if (Array.isArray(value)) {
        return `[${value.map(stableStringify).join(',')}]`;
    }
    const record = value as Record<string, unknown>;
    const members = Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`);
    return `{${members.join(',')}}`;
}

/** 53-bit string hash (cyrb53); two seeds are combined so an accidental collision is not a practical concern. */
function hashText(text: string, seed: number): string {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ code, 2654435761);
        h2 = Math.imul(h2 ^ code, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function hash(text: string): string {
    return `${hashText(text, 0)}${hashText(text, 7)}`;
}

function incomingEdgeKey(edge: EdgeLike): string {
    return stableStringify([edge.source, edge.sourceHandle ?? null, edge.targetHandle ?? null]);
}

/**
 * The fingerprint of every node of the graph, keyed by node id. Computed sources-first and cycle-safe: a node reached
 * again while it is still being computed (only possible in a cyclic graph, which can never be run) contributes a fixed
 * marker instead of recursing forever.
 */
export function nodeFingerprints(graph: FingerprintGraph): Map<string, string> {
    const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
    const incomingByTarget = new Map<string, EdgeLike[]>();
    for (const edge of graph.edges) {
        const incoming = incomingByTarget.get(edge.target) ?? [];
        incoming.push(edge);
        incomingByTarget.set(edge.target, incoming);
    }
    const result = new Map<string, string>();
    const inProgress = new Set<string>();

    const fingerprintOf = (nodeId: string): string => {
        const known = result.get(nodeId);
        if (known !== undefined) {
            return known;
        }
        const node = nodesById.get(nodeId);
        if (!node) {
            return 'missing';
        }
        if (inProgress.has(nodeId)) {
            return 'cycle';
        }
        inProgress.add(nodeId);
        const incoming = (incomingByTarget.get(nodeId) ?? [])
            .filter((edge) => nodesById.has(edge.source))
            .sort((a, b) => incomingEdgeKey(a).localeCompare(incomingEdgeKey(b)));
        const data = node.data ?? {};
        const definition = stableStringify({
            nodeModel: data.nodeModel,
            properties: data.properties,
            retryOptions: data.retryOptions,
            inputs: Object.keys(data.inputs ?? {}).sort(),
            outputs: Object.keys(data.outputs ?? {}).sort(),
            parentId: node.parentId ?? null,
            incoming: incoming.map((edge) => [incomingEdgeKey(edge), fingerprintOf(edge.source)]),
            parent: node.parentId ? fingerprintOf(node.parentId) : null,
        });
        inProgress.delete(nodeId);
        const fingerprint = hash(definition);
        result.set(nodeId, fingerprint);
        return fingerprint;
    };

    graph.nodes.forEach((node) => fingerprintOf(node.id));
    return result;
}

/** One value for the whole graph: the set of node ids and every node's fingerprint. */
export function graphFingerprint(graph: FingerprintGraph): string {
    const fingerprints = nodeFingerprints(graph);
    return hash(stableStringify([...fingerprints.entries()].sort(([a], [b]) => a.localeCompare(b))));
}
