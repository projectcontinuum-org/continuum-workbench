/**
 * Which fields of a workflow node's data the node registry owns, and how a freshly registered definition replaces them.
 *
 * A saved workflow embeds a copy of each node's definition (ports, property schema, ...). When the node's author later
 * changes the definition, the copy in the file is stale. Only the definition is refreshed; everything the user or a run
 * put on the instance (property values, retry options, title, run state, layout, loop membership) stays as it is.
 * Structural types only, so the node:test specs compile on their own.
 */
import { deepEqual } from './FlowVariables';

/**
 * The fields taken from the registered definition. The title and subtitle are left out on purpose: an instance's
 * labels are authored on the canvas and must not be overwritten. `nodeModel` is the lookup key, never replaced.
 */
export const REGISTRY_OWNED_FIELDS = ['description', 'icon', 'inputs', 'outputs', 'propertiesSchema', 'propertiesUISchema'] as const;

export type NodeDataLike = Record<string, any>;
export interface NodeLike { id: string; data?: NodeDataLike | null; [key: string]: any }

/**
 * The node data with the registry-owned fields set from the definition. A field the definition does not carry is
 * removed from the instance (it no longer exists in the registered definition). Returns the same object when nothing
 * differs, so an already fresh node is not treated as edited.
 */
export function mergeNodeDefinition<T extends NodeDataLike | null | undefined>(data: T, definition: NodeDataLike): T {
    if (!data) {
        return data;
    }
    let next: NodeDataLike | undefined;
    for (const field of REGISTRY_OWNED_FIELDS) {
        const wanted = definition[field] ?? undefined;
        const current = data[field] ?? undefined;
        if (deepEqual(current, wanted)) {
            continue;
        }
        next ??= { ...data };
        if (wanted === undefined) {
            delete next[field];
        } else {
            next[field] = wanted;
        }
    }
    return (next ?? data) as T;
}

/**
 * The nodes refreshed from the definitions (keyed by `nodeModel`). Nodes whose model has no definition in the map are
 * kept as they are. Returns the same array when no node changed.
 */
export function applyDefinitions<N extends NodeLike>(nodes: ReadonlyArray<N>, definitions: ReadonlyMap<string, NodeDataLike>): ReadonlyArray<N> {
    let changed = false;
    const next = nodes.map((node) => {
        const model = node.data?.nodeModel;
        const definition = typeof model === 'string' ? definitions.get(model) : undefined;
        if (!definition) {
            return node;
        }
        const data = mergeNodeDefinition(node.data, definition);
        if (data === node.data) {
            return node;
        }
        changed = true;
        return { ...node, data };
    });
    return changed ? next : nodes;
}
