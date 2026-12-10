/**
 * Looking node definitions up through one shared queue, so a workflow with many node types never floods the network
 * with requests and nothing is asked twice.
 *
 * Every per-node-type lookup of an editor (the background refresh after open and reload, Run and Play) goes through one
 * `DefinitionLookupScheduler`. It guarantees:
 *
 * - **A small cap on requests in flight.** The queue it is given (a `p-queue` in the browser) runs at most
 *   `DEFINITION_LOOKUP_CONCURRENCY` lookups at a time; the rest wait their turn.
 * - **One request per node type.** While a type is being looked up (waiting or running), every further caller joins
 *   the same request instead of starting another. A lookup that has finished is forgotten, so a later Run asks again
 *   and gets a fresh definition.
 * - **Run and Play before the background refresh.** A start the user is waiting for is served first, including a type
 *   the background refresh queued earlier and has not started yet: that lookup is moved to the front.
 * - **The timeout counts from the start of the request**, not from when it was queued, so a long queue never turns
 *   into a false "server unreachable". A request that times out frees its slot at once; its late answer is ignored.
 * - **Closing the editor cancels everything.** `dispose` clears what has not started, settles every waiting caller with
 *   a `DefinitionLookupCancelledError`, and ignores answers that arrive later.
 *
 * The queue is injected (`TaskQueue`), so this logic is tested without the browser or the queue library.
 */
import type { NodeDataLike, NodeLike } from './NodeDefinitionMerge';
import {
    DEFINITION_LOOKUP_TIMEOUT_MS, DefinitionLookup, DefinitionLookupCancelledError, refreshNodeDefinitions, RefreshMode,
    RefreshResult, withTimeout,
} from './NodeDefinitionRefresh';

/**
 * How many node-type lookups may be in flight at once for one editor. Small enough that a workflow with many different
 * node types does not choke the network or the API server, large enough that a handful of types still load together.
 */
export const DEFINITION_LOOKUP_CONCURRENCY = 4;

/** `run` is a Run or Play the user is waiting for; `background` is the refresh after open and reload. */
export type LookupPriority = 'background' | 'run';

/** The numbers handed to the queue: a higher number is served first, equal numbers in arrival order. */
export const LOOKUP_PRIORITY_VALUE: Readonly<Record<LookupPriority, number>> = { background: 0, run: 1 };

/** What the scheduler needs from a queue; a task is never rejected, it settles when its work is done. */
export interface TaskQueue {
    /** Runs `task` when a slot is free: higher `priority` first, equal priorities in the order they were added. */
    add(task: () => Promise<void>, priority: number): void;
    /** Drops every task that has not started. Tasks that are running are not interrupted. */
    clear(): void;
}

interface Entry {
    readonly nodeModel: string;
    readonly promise: Promise<NodeDataLike | undefined>;
    resolve(definition: NodeDataLike | undefined): void;
    reject(error: unknown): void;
    /** The request has been sent (a queue slot picked it up). */
    started: boolean;
    /** The caller has an answer (the definition, a failure, a timeout or a cancellation). */
    settled: boolean;
    /** A task at run priority is already waiting for this lookup, so a further Run needs no second one. */
    runTaskQueued: boolean;
}

function newEntry(nodeModel: string): Entry {
    let resolve!: Entry['resolve'];
    let reject!: Entry['reject'];
    const promise = new Promise<NodeDataLike | undefined>((res, rej) => { resolve = res; reject = rej; });
    return { nodeModel, promise, resolve, reject, started: false, settled: false, runTaskQueued: false };
}

export class DefinitionLookupScheduler {
    private readonly entries = new Map<string, Entry>();
    private closed = false;

    /**
     * @param queue the shared queue that limits how many lookups run at once
     * @param fetchDefinition asks the server for one node type; rejects on failure, answers `undefined` when none is registered
     * @param timeoutMs how long a started request may take before it counts as failed
     */
    constructor(
        private readonly queue: TaskQueue,
        private readonly fetchDefinition: DefinitionLookup,
        private readonly timeoutMs: number = DEFINITION_LOOKUP_TIMEOUT_MS,
    ) {}

    /**
     * The registered definition of the node type (`undefined` when none is registered). Joins the lookup of the same
     * type when one is already waiting or running. Rejects with the server's failure or a timeout error, or with a
     * `DefinitionLookupCancelledError` once the scheduler is disposed.
     */
    lookup(nodeModel: string, priority: LookupPriority = 'background'): Promise<NodeDataLike | undefined> {
        if (this.closed) {
            return Promise.reject(new DefinitionLookupCancelledError());
        }
        const existing = this.entries.get(nodeModel);
        if (!existing) {
            const entry = newEntry(nodeModel);
            this.entries.set(nodeModel, entry);
            this.enqueue(entry, priority);
            return entry.promise;
        }
        if (priority === 'run' && !existing.started && !existing.runTaskQueued) {
            // Still waiting at background priority: a task at run priority takes its place at the front. Whichever
            // task reaches a free slot first sends the request; the other finds it started and does nothing.
            this.enqueue(existing, 'run');
        }
        return existing.promise;
    }

    /** Stops everything: queued lookups are dropped, waiting callers are cancelled, later answers are ignored. */
    dispose(): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.queue.clear();
        const waiting = [...this.entries.values()];
        this.entries.clear();
        for (const entry of waiting) {
            this.settle(entry, () => entry.reject(new DefinitionLookupCancelledError()));
        }
    }

    private enqueue(entry: Entry, priority: LookupPriority): void {
        if (priority === 'run') {
            entry.runTaskQueued = true;
        }
        this.queue.add(() => this.send(entry), LOOKUP_PRIORITY_VALUE[priority]);
    }

    /** The queue task: sends the request and holds its slot until the request is answered, fails or times out. */
    private send(entry: Entry): Promise<void> {
        if (entry.started || entry.settled) {
            return Promise.resolve();
        }
        entry.started = true;
        return new Promise<void>((done) => {
            // The timeout starts here, when the request starts. A throw while building the request is a failed lookup.
            const request = new Promise<NodeDataLike | undefined>((resolve) => resolve(this.fetchDefinition(entry.nodeModel)));
            withTimeout(request, this.timeoutMs).then(
                (definition) => { this.settle(entry, () => entry.resolve(definition)); done(); },
                (error) => { this.settle(entry, () => entry.reject(error)); done(); },
            );
        });
    }

    /** Gives the callers their answer once; answers that come in after a timeout or a cancellation change nothing. */
    private settle(entry: Entry, answer: () => void): void {
        if (entry.settled) {
            return;
        }
        entry.settled = true;
        if (this.entries.get(entry.nodeModel) === entry) {
            this.entries.delete(entry.nodeModel);
        }
        answer();
    }
}

/**
 * Refreshes the nodes' definitions with every node type looked up through the scheduler at the given priority. The
 * scheduler applies the timeout from the start of each request, so none is passed here.
 */
export function refreshThroughScheduler<N extends NodeLike>(
    scheduler: DefinitionLookupScheduler,
    nodes: ReadonlyArray<N>,
    mode: RefreshMode,
    priority: LookupPriority,
): Promise<RefreshResult<N>> {
    return refreshNodeDefinitions(nodes, (nodeModel) => scheduler.lookup(nodeModel, priority), mode);
}
