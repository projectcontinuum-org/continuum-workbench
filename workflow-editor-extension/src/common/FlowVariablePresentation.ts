/**
 * Request and presentation of the server's flow-variable answer (`POST /api/v1/workflow/flow-variables`).
 *
 * The editor never merges flow variables itself: the server applies the orchestrator's rule (every ancestor's OWN
 * variables, fan-in order, loop carry) and answers what a node can read. Flow variables are runtime values, so before
 * a run only the built-in `iteration` is known; the answer is a suggestion for the condition builder, never a limit.
 *
 * Structural types only, so the node:test specs compile on their own.
 */

import { FLOW_VARIABLES_KEY } from './FlowVariables';

// ---- request -------------------------------------------------------------------------------------------------

export interface FlowVariablesQuery {
    workflow: { nodes: ReadonlyArray<any>; edges: ReadonlyArray<any>; [key: string]: unknown };
    targetNodeId: string;
    nodeToOutputsMap: Record<string, Record<string, unknown>>;
}

/**
 * The workflow in the shape the server's model requires. The editor's nodes and edges leave out fields the server
 * demands (`selected`, measured size, edge handles); the answer does not depend on them, so they get neutral
 * defaults and every value the caller did have is kept.
 */
export function normalizeWorkflowForFlowVariables(workflow: FlowVariablesQuery['workflow']): FlowVariablesQuery['workflow'] {
    return {
        ...workflow,
        name: typeof workflow.name === 'string' ? workflow.name : '',
        version: typeof workflow.version === 'number' ? workflow.version : 0,
        nodes: workflow.nodes.map((node) => ({
            ...node,
            type: node.type ?? '',
            position: node.position ?? { x: 0, y: 0 },
            data: node.data ?? {},
            selected: node.selected ?? false,
            width: node.width ?? 0,
            height: node.height ?? 0,
        })),
        edges: workflow.edges.map((edge) => ({
            ...edge,
            sourceHandle: edge.sourceHandle ?? '',
            targetHandle: edge.targetHandle ?? '',
        })),
    };
}

/**
 * The request for a node: the workflow and each node's cached outputs reduced to the `$variable` port (the only port
 * the server reads; table locations and data stay out of the request). A node with a cached result keeps an entry
 * even when it set no variable, because "has a result" is what tells the server the node has run.
 */
export function buildFlowVariablesQuery(
    workflow: FlowVariablesQuery['workflow'],
    targetNodeId: string,
    nodeToOutputsMap: Readonly<Record<string, Record<string, unknown> | undefined>> | undefined,
): FlowVariablesQuery {
    const reduced: FlowVariablesQuery['nodeToOutputsMap'] = {};
    Object.entries(nodeToOutputsMap ?? {}).forEach(([nodeId, outputs]) => {
        if (!outputs) return;
        reduced[nodeId] = FLOW_VARIABLES_KEY in outputs ? { [FLOW_VARIABLES_KEY]: outputs[FLOW_VARIABLES_KEY] } : {};
    });
    return { workflow: normalizeWorkflowForFlowVariables(workflow), targetNodeId, nodeToOutputsMap: reduced };
}

/**
 * What the answer depends on: the graph shape (nodes, loop membership, declared input ports, edges), the target and
 * the stored variables. Moving a node or changing a property does not change it, so it does not trigger a new request.
 */
export function flowVariablesQueryKey(query: FlowVariablesQuery): string {
    const nodes = query.workflow.nodes.map((node) => [node.id, node.type ?? '', node.parentId ?? '', Object.keys(node.data?.inputs ?? {})]);
    const edges = query.workflow.edges.map((edge) => [edge.source, edge.target, edge.targetHandle ?? '']);
    return JSON.stringify([query.targetNodeId, nodes, edges, query.nodeToOutputsMap]);
}

// ---- response ------------------------------------------------------------------------------------------------

export type FlowVariableValueType = 'number' | 'string' | 'boolean' | 'unknown';
export type FlowVariableOrigin = 'set' | 'inherited' | 'overridden';
export type FlowVariableScope = 'upstream' | 'loop-carried' | 'builtin' | 'own';

export interface FlowVariableInfoLike {
    name: string;
    value: unknown;
    type: string;
    sourceNodeId: string;
    scope: FlowVariableScope;
    origin: FlowVariableOrigin;
    inheritedValue?: unknown;
}

export interface FlowVariablesResponseLike {
    variables: ReadonlyArray<FlowVariableInfoLike>;
    conflicts: ReadonlyArray<{ name: string; keptFromNodeId: string; ignoredFromNodeId: string }>;
    onlyBuiltIn: boolean;
    someAncestorNotRun: boolean;
}

export type FlowVariableConflict = FlowVariablesResponseLike['conflicts'][number];

/** The read-only variable the orchestrator sets for every loop: the one-based iteration of the innermost loop. */
export const ITERATION_VARIABLE = 'iteration';

export function valueTypeOf(type: string): FlowVariableValueType {
    return type === 'number' || type === 'string' || type === 'boolean' ? type : 'unknown';
}

function byName<T extends { name: string }>(left: T, right: T): number {
    return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
}

// ---- the loop condition picker ----------------------------------------------------------------------------------

/** Where a suggested variable comes from. */
export type FlowVariableChoiceOrigin = 'built-in' | 'upstream' | 'loop';

export interface FlowVariableChoice {
    name: string;
    type: FlowVariableValueType;
    /** The last known value (the built-in variable has none before the loop runs). */
    value?: unknown;
    origin: FlowVariableChoiceOrigin;
    /** The node that set the variable; `title` falls back to the node id. */
    setBy?: { nodeId: string; title: string };
}

export interface LoopFlowVariableChoices {
    choices: FlowVariableChoice[];
    /** Nothing but the built-in `iteration` is known. */
    onlyBuiltIn: boolean;
    /** An ancestor has no stored result, so the variables it sets are unknown. */
    someUpstreamNotRun: boolean;
}

/** The picker's suggestions from the server's answer: `iteration` first, then the rest by name. */
export function choicesFromResponse(
    response: FlowVariablesResponseLike,
    titleOf: (nodeId: string) => string | undefined = () => undefined,
): LoopFlowVariableChoices {
    const toChoice = (info: FlowVariableInfoLike): FlowVariableChoice => ({
        name: info.name,
        type: valueTypeOf(info.type),
        value: info.value,
        origin: info.scope === 'builtin' ? 'built-in' : info.scope === 'loop-carried' ? 'loop' : 'upstream',
        ...(info.scope === 'builtin' ? {} : { setBy: { nodeId: info.sourceNodeId, title: titleOf(info.sourceNodeId) || info.sourceNodeId } }),
    });
    const all = response.variables.map(toChoice);
    const builtIn = all.find((choice) => choice.name === ITERATION_VARIABLE && choice.origin === 'built-in')
        ?? (response.variables.some((info) => info.name === ITERATION_VARIABLE) ? undefined : { name: ITERATION_VARIABLE, type: 'number' as const, origin: 'built-in' as const });
    const rest = all.filter((choice) => choice !== builtIn).sort(byName);
    return {
        choices: builtIn ? [builtIn, ...rest] : rest,
        onlyBuiltIn: response.onlyBuiltIn,
        someUpstreamNotRun: response.someAncestorNotRun,
    };
}

/** The comparison operators the builder offers for a variable of this type; unknown types keep every comparison. */
export function builderOperatorsForType(type: FlowVariableValueType): string[] {
    switch (type) {
        case 'boolean':
        case 'string': return ['==', '!='];
        default: return ['==', '!=', '<', '<=', '>', '>='];
    }
}

export const NO_VARIABLES_HINT =
    'No flow variables known yet. Run the upstream nodes to see their flow variables here. You can still type any variable name.';

export const SOME_UPSTREAM_NOT_RUN_HINT =
    'Some upstream nodes have not run, so the flow variables they set are not listed. Run them to see more.';

export const FLOW_VARIABLES_LOADING_HINT = 'Loading flow variables…';

export function flowVariablesErrorHint(message: string): string {
    return `Flow variables could not be loaded (${message}). You can still type any variable name.`;
}

/** One-line description of a suggestion for the picker, e.g. `number = 3, from Create Table`. */
export function choiceDescription(choice: FlowVariableChoice): string {
    if (choice.origin === 'built-in') return 'number, current iteration (starts at 1)';
    const shown = choice.type === 'unknown' ? 'other value' : `${choice.type} = ${String(choice.value)}`;
    const where = choice.origin === 'loop' ? ' (set in the loop)' : '';
    return `${shown}${where}${choice.setBy ? `, from ${choice.setBy.title}` : ''}`;
}

// ---- the Node Outputs tab ---------------------------------------------------------------------------------------

export interface FlowVariableRow {
    name: string;
    value: unknown;
    origin: FlowVariableOrigin;
    /** For `overridden`: the inherited value the node replaced. */
    inheritedValue?: unknown;
    sourceNodeId: string;
}

/** One row per variable of the server's answer, sorted by name. */
export function rowsFromResponse(response: FlowVariablesResponseLike): FlowVariableRow[] {
    return response.variables
        .map((info): FlowVariableRow => ({
            name: info.name,
            value: info.value,
            origin: info.origin,
            sourceNodeId: info.sourceNodeId,
            ...(info.origin === 'overridden' ? { inheritedValue: info.inheritedValue } : {}),
        }))
        .sort(byName);
}
