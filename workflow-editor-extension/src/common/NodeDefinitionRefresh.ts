/**
 * Refreshing a workflow's embedded node definitions from the registry, as pure orchestration over an injected lookup.
 *
 * - `best-effort` (the background refresh after open / reload): whatever could be fetched is applied; failures only come
 *   back as warnings, so the workflow stays usable with its embedded definitions. The workflow is already on screen
 *   when this runs; nothing waits for it.
 * - `all-or-nothing` (before a full Run or a node Play): when the server cannot be asked (network error, 5xx, timeout)
 *   or refuses the lookup (4xx other than 404) nothing is applied and the caller must not start, so stale metadata is
 *   never sent silently. A node type that is not registered (404) is reported in `failures` (`unregisteredModels`) but
 *   does not fail the refresh itself; whether the run may start depends on whether that node would execute (see
 *   `UnregisteredNodeBlock.ts`), because the platform cannot run it and would wait for it.
 *
 * Each distinct node model is looked up once, however many nodes use it.
 */
import { applyDefinitions, NodeDataLike, NodeLike } from './NodeDefinitionMerge';
import { isPathSegment } from './SafeEncoding';

/** Resolves the registered definition, `undefined` when none is registered (404); rejects when the lookup failed. */
export type DefinitionLookup = (nodeModel: string) => Promise<NodeDataLike | undefined>;

/**
 * Looks a node type up by its exact id through `request`, which puts the id into a URL path. An id that cannot be a
 * path segment (`..`) is answered as not registered without asking: no node type can have that id, and reporting the
 * server as unreachable for it would send the user looking for the wrong problem. Real failures of `request` (network,
 * 5xx, timeout) still reject, so they stay "unreachable".
 */
export function lookupRegistered<T>(nodeId: string, request: (nodeId: string) => Promise<T | undefined>): Promise<T | undefined> {
    return isPathSegment(nodeId) ? request(nodeId) : Promise.resolve(undefined);
}

export type RefreshMode = 'best-effort' | 'all-or-nothing';

/**
 * How long one definition lookup may take once its request has started before it counts as failed (`unavailable`). It
 * applies to the background refresh after open/reload, Run and Play alike, so a server that accepts the connection but
 * never answers can neither hold a lookup slot forever nor leave a start doing nothing. The time spent waiting in the
 * lookup queue does not count (see `DefinitionLookupQueue.ts`).
 */
export const DEFINITION_LOOKUP_TIMEOUT_MS = 5000;

export interface RefreshFailure {
    nodeModel: string;
    /** `missing`: not registered (404). `rejected`: the server refused the lookup (other 4xx). `unavailable`: network, 5xx, timeout. */
    reason: 'missing' | 'unavailable' | 'rejected';
    /** The HTTP status for `rejected`. */
    status?: number;
    message: string;
}

export interface RefreshResult<N extends NodeLike> {
    /** The nodes to use: refreshed, or the very same array when nothing changed or the refresh was refused. */
    nodes: ReadonlyArray<N>;
    /** True when `nodes` differs from the input. */
    changed: boolean;
    failures: RefreshFailure[];
    /**
     * False only for `all-or-nothing` when the server could not be asked for at least one node type: the caller must
     * not start the run. Unregistered node types are listed in `failures` but do not make this false.
     */
    ok: boolean;
    /** The node types that were looked up (the distinct models of the input nodes). Nodes of other types were not covered. */
    lookedUpModels: ReadonlyArray<string>;
    /**
     * The registered definitions that were fetched, by node model (empty when the refresh was refused). A caller whose
     * graph changed while the lookups ran applies them to the graph as it is then, not to the `nodes` above.
     */
    definitions: ReadonlyMap<string, NodeDataLike>;
}

/** The distinct node models of the nodes, in first-seen order. */
export function distinctNodeModels(nodes: ReadonlyArray<NodeLike>): string[] {
    const models = new Set<string>();
    for (const node of nodes) {
        const model = node.data?.nodeModel;
        if (typeof model === 'string' && model !== '') {
            models.add(model);
        }
    }
    return [...models];
}

/**
 * The failures that stop a run: the server could not be asked (network error, 5xx, timeout). A node type that is not
 * registered (`missing`) does not stop it; the node keeps its saved definition.
 */
export function blockingFailures(failures: ReadonlyArray<RefreshFailure>): RefreshFailure[] {
    return failures.filter((failure) => failure.reason !== 'missing');
}

/** The node types the registry does not know (404): they cannot run, whatever their saved definition says. */
export function unregisteredModels(failures: ReadonlyArray<RefreshFailure>): string[] {
    return failures.filter((failure) => failure.reason === 'missing').map((failure) => failure.nodeModel);
}

/** A lookup the server answered with a non-2xx status; the status travels with the error so nothing parses its text. */
export class DefinitionLookupError extends Error {
    constructor(readonly status: number, message: string) {
        super(message);
        this.name = 'DefinitionLookupError';
    }
}

/** The HTTP status of a refused lookup when it is a client error (4xx); undefined for network errors, 5xx and timeouts. */
export function clientErrorStatus(error: unknown): number | undefined {
    const status = (error as { status?: unknown } | undefined)?.status;
    return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

/**
 * A lookup that was dropped because the editor it belonged to was closed. It is not a failure of the server: the
 * refresh rethrows it instead of reporting `unavailable`, and whoever started the refresh ignores it (there is nobody
 * left to tell).
 */
export class DefinitionLookupCancelledError extends Error {
    constructor() {
        super('The node definition lookup was cancelled.');
        this.name = 'DefinitionLookupCancelledError';
    }
}

export function isLookupCancelled(error: unknown): boolean {
    return error instanceof DefinitionLookupCancelledError;
}

export interface RefreshOptions {
    /**
     * Gives up on a single lookup after this many milliseconds, counted from the call to `lookup`, and counts it as
     * `unavailable`. No limit when absent. A lookup that waits in a queue before its request starts must apply its own
     * timeout from the start of the request instead (the scheduler in `DefinitionLookupQueue.ts` does), or the wait
     * would count against it.
     */
    timeoutMs?: number;
}

/** Rejects with a timeout error when `promise` does not settle within `ms`; the timer never outlives the promise. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
        promise.then(
            (value) => { clearTimeout(timer); resolve(value); },
            (error) => { clearTimeout(timer); reject(error); },
        );
    });
}

export async function refreshNodeDefinitions<N extends NodeLike>(
    nodes: ReadonlyArray<N>,
    lookup: DefinitionLookup,
    mode: RefreshMode,
    options: RefreshOptions = {},
): Promise<RefreshResult<N>> {
    const models = distinctNodeModels(nodes);
    const definitions = new Map<string, NodeDataLike>();
    const failures: RefreshFailure[] = [];
    await Promise.all(models.map(async (nodeModel) => {
        try {
            const pending = lookup(nodeModel);
            const definition = await (options.timeoutMs === undefined ? pending : withTimeout(pending, options.timeoutMs));
            if (definition) {
                definitions.set(nodeModel, definition);
            } else {
                failures.push({ nodeModel, reason: 'missing', message: `No definition is registered for ${nodeModel}.` });
            }
        } catch (error) {
            if (isLookupCancelled(error)) {
                throw error;
            }
            const status = clientErrorStatus(error);
            failures.push({
                nodeModel,
                reason: status === undefined ? 'unavailable' : 'rejected',
                status,
                message: `The definition of ${nodeModel} could not be loaded (${error instanceof Error ? error.message : String(error)}).`,
            });
        }
    }));
    failures.sort((left, right) => models.indexOf(left.nodeModel) - models.indexOf(right.nodeModel));
    if (mode === 'all-or-nothing' && blockingFailures(failures).length > 0) {
        return { nodes, changed: false, failures, ok: false, lookedUpModels: models, definitions: new Map() };
    }
    const refreshed = applyDefinitions(nodes, definitions);
    return { nodes: refreshed, changed: refreshed !== nodes, failures, ok: true, lookedUpModels: models, definitions };
}

/** One line for the non-blocking warning shown after open/reload. */
export function openWarning(failures: ReadonlyArray<RefreshFailure>): string | undefined {
    if (failures.length === 0) {
        return undefined;
    }
    return `Some node definitions could not be refreshed and the saved ones are used: ${failures.map((f) => f.nodeModel).join(', ')}.`;
}

/**
 * The actionable reason shown when a run is refused because a definition could not be refreshed: an unreachable server
 * (network, 5xx, timeout) and a lookup the server refused (4xx other than 404) are told apart. Complete sentences
 * without a lead-in: the place that shows it says what could not start ("Could not start the workflow. ...").
 */
export function runBlockedMessage(failures: ReadonlyArray<RefreshFailure>): string {
    const sentences: string[] = [];
    const unreachable = failures.filter((f) => f.reason === 'unavailable');
    if (unreachable.length > 0) {
        sentences.push(`The current definition of ${unreachable.map((f) => f.nodeModel).join(', ')} could not be loaded because the API server could not be reached. Check that it is running, then try again.`);
    }
    const rejected = failures.filter((f) => f.reason === 'rejected');
    if (rejected.length > 0) {
        sentences.push(`Node definition lookup failed (${[...new Set(rejected.map((f) => `HTTP ${f.status}`))].join(', ')}) for ${rejected.map((f) => f.nodeModel).join(', ')}.`);
    }
    return sentences.join(' ');
}
