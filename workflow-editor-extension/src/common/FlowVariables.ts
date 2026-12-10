/**
 * Small helpers for reading a node's stored outputs. The editor does not merge flow variables: what a node can read
 * (inherited from its ancestors, carried by a loop) is answered by the server (`POST /api/v1/workflow/flow-variables`,
 * see FlowVariablePresentation.ts); only what a single node stored itself is read here.
 *
 * Structural types only (no reactflow / @continuum/core imports), so the node:test specs compile on their own.
 */

/** Reserved output key holding the variables a node set itself. Mirrors `NodeOutputSystemPort.VARIABLE`. */
export const FLOW_VARIABLES_KEY = '$variable';

/** Reserved output key of a failed node. Mirrors `NodeOutputSystemPort.ERROR`. */
export const ERROR_KEY = '$error';

/** Every key starting with `$` is a system key, not a data port. */
export function isSystemKey(key: string): boolean {
    return key.startsWith('$');
}

export type FlowVariables = Record<string, unknown>;

/** The part of a node's outputs map this module reads. */
export type NodeOutputsLike = Record<string, { data?: unknown } | undefined>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The variables a node set itself (`outputs["$variable"].data`), or `{}` when absent or not a JSON object. */
export function ownFlowVariables(outputs: NodeOutputsLike | null | undefined): FlowVariables {
    const data = outputs?.[FLOW_VARIABLES_KEY]?.data;
    if (!isPlainObject(data)) {
        return {};
    }
    const variables: FlowVariables = {};
    for (const [name, value] of Object.entries(data)) {
        if (value !== null && value !== undefined) {
            variables[name] = value;
        }
    }
    return variables;
}

/** The output keys to list as ports: data ports plus `$error` (first, so a failed node opens on its error). */
export function dataPortIds(outputs: NodeOutputsLike | null | undefined): string[] {
    const keys = Object.keys(outputs ?? {});
    const dataPorts = keys.filter((key) => !isSystemKey(key));
    return keys.includes(ERROR_KEY) ? [ERROR_KEY, ...dataPorts] : dataPorts;
}

/** Structural equality of decoded JSON values (key order of objects does not matter). */
export function deepEqual(left: unknown, right: unknown): boolean {
    if (left === right) {
        return true;
    }
    if (Array.isArray(left) || Array.isArray(right)) {
        if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
            return false;
        }
        return left.every((item, index) => deepEqual(item, right[index]));
    }
    if (isPlainObject(left) && isPlainObject(right)) {
        const leftKeys = Object.keys(left);
        const rightKeys = Object.keys(right);
        if (leftKeys.length !== rightKeys.length) {
            return false;
        }
        return leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key]));
    }
    return false;
}
