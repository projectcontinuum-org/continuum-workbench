/**
 * The workflow in the shape the platform's request model requires, for every request that carries one (start, partial
 * run, validate, schedule, flow variables).
 *
 * The editor's nodes and edges are React Flow objects and leave out fields the platform's model has no default for:
 * a node dropped from the palette and never clicked has no `selected`, an unmeasured node has no size, an edge drawn
 * from a port without a handle id has none to send. The platform then answers 400 "Failed to read request" before it
 * looks at the workflow. Those fields are editor state the platform does not use, so a neutral default is enough.
 *
 * Rules:
 * - only a missing (absent or null) required field is filled; every value the editor has is kept as it is;
 * - fields the model has a default for are never added (the platform compares the definition copies it receives
 *   with the registry and would report a difference for an invented one); only an explicit null, which the model
 *   refuses for them, is dropped;
 * - identity fields (node and edge ids, edge endpoints) are never invented: there is no neutral value for them;
 * - the input is never changed. The result is a copy for the request, so the editor's state, the run cache
 *   fingerprints and the saved file keep exactly what the editor has (no defaults, no run state of their own).
 *
 * Required fields come from the platform's `ContinuumWorkflowModel` (workflow, node, position, node data, edge).
 * Structural types only, so the node:test specs compile on their own.
 */

type Loose = Record<string, any>;

export interface RequestWorkflowLike {
    nodes?: ReadonlyArray<any> | null;
    edges?: ReadonlyArray<any> | null;
    [key: string]: any;
}

const isMissing = (value: unknown): boolean => value === undefined || value === null;

/** The object with each default applied to a missing field; the very same object when nothing was missing. */
function fillMissing<T extends object>(value: T, defaults: Loose): T {
    const record = value as Loose;
    const missing = Object.keys(defaults).filter((key) => isMissing(record[key]));
    return missing.length === 0 ? value : { ...value, ...Object.fromEntries(missing.map((key) => [key, defaults[key]])) };
}

/** The object without the listed fields that are null; the very same object when none is. */
function withoutNulls<T extends object>(value: T, keys: readonly string[]): T {
    const record = value as Loose;
    const nulls = keys.filter((key) => record[key] === null);
    if (nulls.length === 0) {
        return value;
    }
    const copy = { ...record };
    nulls.forEach((key) => delete copy[key]);
    return copy as T;
}

/** Node data fields the model requires; a node type's data always carries them, a hand-written file may not. */
const REQUIRED_DATA_DEFAULTS = { description: '', title: '', nodeModel: '' };
/** Node data fields with a model default that refuse an explicit null. */
const DEFAULTED_DATA_FIELDS = ['properties', 'propertiesSchema', 'propertiesUISchema'] as const;

function normalizeNode(node: Loose): Loose {
    const data = withoutNulls(fillMissing(node.data ?? {}, REQUIRED_DATA_DEFAULTS), DEFAULTED_DATA_FIELDS);
    const position = fillMissing(node.position ?? {}, { x: 0, y: 0 });
    return fillMissing({ ...node, position, data }, { type: '', width: 0, height: 0, selected: false });
}

function normalizeEdge(edge: Loose): Loose {
    return fillMissing(edge, { sourceHandle: '', targetHandle: '' });
}

export function normalizeWorkflowForRequest<W extends RequestWorkflowLike>(workflow: W): W {
    return withoutNulls({
        ...workflow,
        name: typeof workflow.name === 'string' ? workflow.name : '',
        version: typeof workflow.version === 'number' ? workflow.version : 0,
        nodes: (workflow.nodes ?? []).map(normalizeNode),
        edges: (workflow.edges ?? []).map(normalizeEdge),
    }, ['active']) as W;
}
