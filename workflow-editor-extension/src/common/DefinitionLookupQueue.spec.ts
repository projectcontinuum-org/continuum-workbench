import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFINITION_LOOKUP_CONCURRENCY, DefinitionLookupScheduler, LOOKUP_PRIORITY_VALUE, refreshThroughScheduler, TaskQueue,
} from './DefinitionLookupQueue';
import { DefinitionLookup, DefinitionLookupCancelledError, DefinitionLookupError, isLookupCancelled } from './NodeDefinitionRefresh';

/** A queue like p-queue: at most `limit` tasks run, the highest priority starts first, equal priorities in arrival order. */
class FakeQueue implements TaskQueue {
    running = 0;
    maxRunning = 0;
    clears = 0;
    private waiting: Array<{ task: () => Promise<void>; priority: number; order: number }> = [];
    private arrivals = 0;

    constructor(readonly limit: number) {}

    get queued(): number { return this.waiting.length; }

    add(task: () => Promise<void>, priority: number): void {
        this.waiting.push({ task, priority, order: this.arrivals++ });
        this.pump();
    }

    clear(): void {
        this.clears++;
        this.waiting = [];
    }

    private pump(): void {
        while (this.running < this.limit && this.waiting.length > 0) {
            const next = this.waiting.reduce((best, item) =>
                item.priority > best.priority || (item.priority === best.priority && item.order < best.order) ? item : best);
            this.waiting = this.waiting.filter((item) => item !== next);
            this.running++;
            this.maxRunning = Math.max(this.maxRunning, this.running);
            void next.task().then(() => {
                this.running--;
                this.pump();
            });
        }
    }
}

/** A server that answers when the test says so; counts what it was asked and how many requests were open at once. */
function fakeServer() {
    const asked: string[] = [];
    const open = new Map<string, { resolve: (value: Record<string, any> | undefined) => void; reject: (error: unknown) => void }>();
    let maxOpen = 0;
    const fetchDefinition: DefinitionLookup = (nodeModel) => {
        asked.push(nodeModel);
        return new Promise((resolve, reject) => {
            open.set(nodeModel, {
                resolve: (value) => { open.delete(nodeModel); resolve(value); },
                reject: (error) => { open.delete(nodeModel); reject(error); },
            });
            maxOpen = Math.max(maxOpen, open.size);
        });
    };
    return {
        fetchDefinition,
        asked,
        get openModels() { return [...open.keys()]; },
        get maxOpen() { return maxOpen; },
        answer: (nodeModel: string, definition: Record<string, any> = { description: `definition of ${nodeModel}` }) => open.get(nodeModel)!.resolve(definition),
        answerNotRegistered: (nodeModel: string) => open.get(nodeModel)!.resolve(undefined),
        fail: (nodeModel: string, error: unknown) => open.get(nodeModel)!.reject(error),
    };
}

/** Lets the promise callbacks that are already due run (the timers stay as they are). */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Answers every request until none is left open, so no request timer outlives the test. */
async function drain(server: { openModels: string[]; answer: (nodeModel: string) => void }): Promise<void> {
    while (server.openModels.length > 0) {
        server.answer(server.openModels[0]);
        await flush();
    }
}

const nodesOf = (...models: string[]) => models.map((nodeModel, index) => ({ id: String(index), data: { nodeModel } }));

describe('DefinitionLookupScheduler: how many lookups run at once', () => {
    it('never has more requests in flight than the limit, however many node types there are', async () => {
        const queue = new FakeQueue(DEFINITION_LOOKUP_CONCURRENCY);
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(queue, server.fetchDefinition);
        const models = Array.from({ length: 12 }, (_, index) => `m.type${index}`);
        const answers = models.map((model) => scheduler.lookup(model));
        await flush();
        assert.equal(server.openModels.length, 4);
        assert.equal(queue.queued, 8);
        while (server.openModels.length > 0) {
            server.answer(server.openModels[0]);
            await flush();
            assert.ok(server.openModels.length <= DEFINITION_LOOKUP_CONCURRENCY);
        }
        const definitions = await Promise.all(answers);
        assert.equal(definitions.length, 12);
        assert.ok(definitions.every((definition, index) => definition?.description === `definition of ${models[index]}`));
        assert.equal(server.maxOpen, 4);
        assert.equal(queue.maxRunning, 4);
        assert.deepEqual([...server.asked].sort(), [...models].sort());
    });

    it('runs four lookups at a time by default (a named, documented limit)', () => {
        assert.equal(DEFINITION_LOOKUP_CONCURRENCY, 4);
    });

    it('starts the next waiting lookup as soon as a slot is free, in the order they were asked', async () => {
        const queue = new FakeQueue(2);
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(queue, server.fetchDefinition);
        const asked = ['a', 'b', 'c', 'd'].map((model) => scheduler.lookup(model));
        await flush();
        assert.deepEqual(server.asked, ['a', 'b']);
        server.answer('b');
        await flush();
        assert.deepEqual(server.asked, ['a', 'b', 'c']);
        server.answer('a');
        await flush();
        assert.deepEqual(server.asked, ['a', 'b', 'c', 'd']);
        await drain(server);
        await Promise.all(asked);
    });
});

describe('DefinitionLookupScheduler: one request per node type', () => {
    it('joins a second caller to the request that is already running', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(4), server.fetchDefinition);
        const first = scheduler.lookup('a');
        const second = scheduler.lookup('a', 'run');
        await flush();
        assert.deepEqual(server.asked, ['a']);
        server.answer('a', { description: 'shared' });
        assert.deepEqual(await Promise.all([first, second]), [{ description: 'shared' }, { description: 'shared' }]);
    });

    it('joins a second caller to a lookup that is still waiting in the queue', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(1), server.fetchDefinition);
        void scheduler.lookup('a');
        const waiting = scheduler.lookup('b');
        const joined = scheduler.lookup('b');
        await flush();
        server.answer('a');
        await flush();
        assert.deepEqual(server.asked, ['a', 'b']);
        server.answer('b');
        assert.deepEqual(await Promise.all([waiting, joined]), [{ description: 'definition of b' }, { description: 'definition of b' }]);
    });

    it('asks again once the lookup has finished, so a later Run gets a fresh definition', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(4), server.fetchDefinition);
        const first = scheduler.lookup('a');
        await flush();
        server.answer('a', { description: 'old' });
        assert.deepEqual(await first, { description: 'old' });
        const second = scheduler.lookup('a', 'run');
        await flush();
        assert.deepEqual(server.asked, ['a', 'a']);
        server.answer('a', { description: 'new' });
        assert.deepEqual(await second, { description: 'new' });
    });

    it('lets a Run join the background refresh of a whole workflow without repeating any request', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(4), server.fetchDefinition);
        const nodes = nodesOf('m.a', 'm.b', 'm.c', 'm.d', 'm.e', 'm.f', 'm.a');
        const background = refreshThroughScheduler(scheduler, nodes, 'best-effort', 'background');
        const run = refreshThroughScheduler(scheduler, nodes, 'all-or-nothing', 'run');
        await flush();
        while (server.openModels.length > 0) {
            server.answer(server.openModels[0]);
            await flush();
        }
        const [backgroundResult, runResult] = await Promise.all([background, run]);
        assert.equal(server.asked.length, 6);
        assert.equal(new Set(server.asked).size, 6);
        assert.equal(runResult.ok, true);
        assert.equal(runResult.definitions.size, 6);
        assert.equal(backgroundResult.definitions.size, 6);
    });

    it('reports a failure of a shared request to every caller', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(4), server.fetchDefinition);
        const background = refreshThroughScheduler(scheduler, nodesOf('m.a'), 'best-effort', 'background');
        const run = refreshThroughScheduler(scheduler, nodesOf('m.a'), 'all-or-nothing', 'run');
        await flush();
        server.fail('m.a', new DefinitionLookupError(503, 'down'));
        const [backgroundResult, runResult] = await Promise.all([background, run]);
        assert.deepEqual(backgroundResult.failures.map((failure) => failure.reason), ['unavailable']);
        assert.equal(runResult.ok, false);
        assert.equal(server.asked.length, 1);
    });
});

describe('DefinitionLookupScheduler: Run and Play before the background refresh', () => {
    it('serves a Run lookup before the background lookups that are still waiting', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(1), server.fetchDefinition);
        const lookups = [
            scheduler.lookup('bg1'),
            scheduler.lookup('bg2'),
            scheduler.lookup('bg3'),
            scheduler.lookup('run1', 'run'),
        ];
        await flush();
        server.answer('bg1');
        await flush();
        assert.deepEqual(server.asked, ['bg1', 'run1']);
        await drain(server);
        await Promise.all(lookups);
    });

    it('moves a background lookup that is still waiting to the front when a Run needs it, and asks only once', async () => {
        const queue = new FakeQueue(1);
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(queue, server.fetchDefinition);
        void scheduler.lookup('bg1');
        void scheduler.lookup('bg2');
        const promoted = scheduler.lookup('bg3');
        const run = scheduler.lookup('bg3', 'run');
        await flush();
        server.answer('bg1');
        await flush();
        assert.deepEqual(server.asked, ['bg1', 'bg3']);
        server.answer('bg3', { description: 'for the run' });
        assert.deepEqual(await Promise.all([promoted, run]), [{ description: 'for the run' }, { description: 'for the run' }]);
        await flush();
        // The leftover background task of bg3 holds no slot: bg2 follows at once and nothing runs twice.
        assert.deepEqual(server.asked, ['bg1', 'bg3', 'bg2']);
        server.answer('bg2');
        await flush();
        assert.equal(queue.running, 0);
        assert.equal(queue.maxRunning, 1);
        assert.equal(server.asked.length, 3);
    });

    it('keeps Run lookups in the order they were asked among themselves', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(1), server.fetchDefinition);
        void scheduler.lookup('bg1');
        void scheduler.lookup('bg2');
        void scheduler.lookup('run1', 'run');
        void scheduler.lookup('run2', 'run');
        await flush();
        for (let index = 0; index < 4; index++) {
            server.answer(server.openModels[0]);
            await flush();
        }
        assert.deepEqual(server.asked, ['bg1', 'run1', 'run2', 'bg2']);
    });

    it('hands the queue a higher number for a Run than for the background refresh', () => {
        assert.ok(LOOKUP_PRIORITY_VALUE.run > LOOKUP_PRIORITY_VALUE.background);
    });
});

describe('DefinitionLookupScheduler: the timeout', () => {
    afterEach(() => mock.timers.reset());

    it('counts the timeout from the start of the request, not from when it was queued', async () => {
        mock.timers.enable({ apis: ['setTimeout'] });
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(1), server.fetchDefinition, 5000);
        const first = scheduler.lookup('a');
        const second = scheduler.lookup('b');
        await flush();
        mock.timers.tick(4000);
        server.answer('a');
        assert.equal((await first)?.description, 'definition of a');
        await flush();
        // b started at 4 s; at 8 s it has waited 8 s since it was asked but only 4 s since its request started.
        mock.timers.tick(4000);
        await flush();
        server.answer('b');
        assert.equal((await second)?.description, 'definition of b');
    });

    it('gives up on a request that does not answer within the timeout and frees its slot for the next one', async () => {
        mock.timers.enable({ apis: ['setTimeout'] });
        const queue = new FakeQueue(1);
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(queue, server.fetchDefinition, 5000);
        const hung = scheduler.lookup('hung');
        const next = scheduler.lookup('next');
        const failure = assert.rejects(hung, /timed out after 5000 ms/);
        await flush();
        assert.deepEqual(server.asked, ['hung']);
        mock.timers.tick(5000);
        await failure;
        await flush();
        assert.deepEqual(server.asked, ['hung', 'next']);
        assert.equal(queue.running, 1);
        server.answer('next');
        assert.equal((await next)?.description, 'definition of next');
    });

    it('ignores the answer of a request that already timed out, and asks again for a new lookup', async () => {
        mock.timers.enable({ apis: ['setTimeout'] });
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(4), server.fetchDefinition, 5000);
        const hung = scheduler.lookup('a');
        const failure = assert.rejects(hung, /timed out/);
        await flush();
        mock.timers.tick(5000);
        await failure;
        server.answer('a', { description: 'too late' });
        await flush();
        const again = scheduler.lookup('a', 'run');
        await flush();
        assert.deepEqual(server.asked, ['a', 'a']);
        server.answer('a', { description: 'fresh' });
        assert.deepEqual(await again, { description: 'fresh' });
    });

    it('turns a timeout into the unreachable failure that blocks a Run', async () => {
        mock.timers.enable({ apis: ['setTimeout'] });
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(4), server.fetchDefinition, 5000);
        const run = refreshThroughScheduler(scheduler, nodesOf('m.a'), 'all-or-nothing', 'run');
        await flush();
        mock.timers.tick(5000);
        const result = await run;
        assert.equal(result.ok, false);
        assert.deepEqual(result.failures.map((failure) => failure.reason), ['unavailable']);
    });
});

describe('DefinitionLookupScheduler: a lookup that goes wrong', () => {
    it('counts a request that throws while it is being built as a failed lookup and frees the slot', async () => {
        const queue = new FakeQueue(1);
        const scheduler = new DefinitionLookupScheduler(queue, (nodeModel) => {
            if (nodeModel === 'bad') throw new Error('cannot build the request');
            return Promise.resolve({ description: nodeModel });
        });
        await assert.rejects(scheduler.lookup('bad'), /cannot build the request/);
        assert.deepEqual(await scheduler.lookup('good'), { description: 'good' });
        await flush();
        assert.equal(queue.running, 0);
    });

    it('answers undefined for a node type that is not registered', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(4), server.fetchDefinition);
        const answer = scheduler.lookup('m.unknown');
        await flush();
        server.answerNotRegistered('m.unknown');
        assert.equal(await answer, undefined);
    });
});

describe('DefinitionLookupScheduler: closing the editor', () => {
    it('clears the queue, cancels every waiting caller and starts no more requests', async () => {
        const queue = new FakeQueue(1);
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(queue, server.fetchDefinition);
        const running = scheduler.lookup('a');
        const waiting = scheduler.lookup('b');
        const joined = scheduler.lookup('b', 'run');
        const outcomes = [running, waiting, joined].map((answer) => assert.rejects(answer, (error) => isLookupCancelled(error)));
        await flush();
        scheduler.dispose();
        await Promise.all(outcomes);
        assert.equal(queue.clears, 1);
        assert.equal(queue.queued, 0);
        server.answer('a');
        await flush();
        assert.deepEqual(server.asked, ['a']);
    });

    it('ignores the answer that arrives after the editor was closed', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(4), server.fetchDefinition);
        const lookup = scheduler.lookup('a');
        const outcome = assert.rejects(lookup, DefinitionLookupCancelledError);
        await flush();
        scheduler.dispose();
        await outcome;
        server.answer('a', { description: 'late' });
        await flush();
        // Nothing starts or settles again: the lookup stays cancelled and the next one is refused.
        await assert.rejects(scheduler.lookup('a'), (error) => isLookupCancelled(error));
        assert.deepEqual(server.asked, ['a']);
    });

    it('refuses new lookups after it was closed', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(4), server.fetchDefinition);
        scheduler.dispose();
        await assert.rejects(scheduler.lookup('a', 'run'), (error) => isLookupCancelled(error));
        assert.deepEqual(server.asked, []);
    });

    it('can be closed twice', () => {
        const queue = new FakeQueue(1);
        const scheduler = new DefinitionLookupScheduler(queue, fakeServer().fetchDefinition);
        scheduler.dispose();
        scheduler.dispose();
        assert.equal(queue.clears, 1);
    });

    it('ends a refresh with a cancellation, not with an unreachable-server failure', async () => {
        const server = fakeServer();
        const scheduler = new DefinitionLookupScheduler(new FakeQueue(2), server.fetchDefinition);
        const run = refreshThroughScheduler(scheduler, nodesOf('m.a', 'm.b', 'm.c'), 'all-or-nothing', 'run');
        const outcome = assert.rejects(run, (error) => isLookupCancelled(error));
        await flush();
        scheduler.dispose();
        await outcome;
        await drain(server);
    });
});
