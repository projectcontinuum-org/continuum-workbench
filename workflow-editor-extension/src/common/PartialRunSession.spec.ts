import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { EditorRunEvent } from './EditorRunState';
import {
    PartialRunSession,
    type Clock,
    type RunRecord,
    type RunWatchHandle,
} from './PartialRunSession';

const flush = async () => { for (let i = 0; i < 20; i++) { await Promise.resolve(); } };
const timings = { quietPeriodMs: 100, pollIntervalMs: 10, pollTimeoutMs: 50 };

function setup(options: { reads?: Array<RunRecord | Error>; startError?: Error; watchThrows?: boolean } = {}) {
    const events: EditorRunEvent[] = [];
    const calls: string[] = [];
    const timers: Array<{ callback: () => void; cancelled: boolean }> = [];
    const reads = [...(options.reads ?? [])];
    const handle: RunWatchHandle & { closed: number } = { closed: 0, close() { this.closed++; } };
    const clock: Clock = {
        sleep: async () => undefined,
        schedule: (callback) => {
            const timer = { callback, cancelled: false };
            timers.push(timer);
            return () => { timer.cancelled = true; };
        },
    };
    const session = new PartialRunSession<string>({
        starter: {
            startPartial: async () => {
                if (options.startError) { throw options.startError; }
                return { workflowId: 'r1', warnings: [] };
            },
        },
        watcher: { watch: () => { if (options.watchThrows) { throw new Error('no mqtt'); } return handle; } },
        reader: {
            readRun: async () => {
                calls.push('read');
                const next = reads.length > 1 ? reads.shift() : reads[0];
                if (next instanceof Error) { throw next; }
                return next ?? { status: 'RUNNING' };
            },
        },
        controller: {
            cancel: async (id) => { calls.push(`cancel:${id}`); },
            terminate: async (id) => { calls.push(`terminate:${id}`); },
        },
        clock,
        onEvent: (event) => events.push(event),
    }, timings);
    const request = { workflow: 'w', targetNodeId: 'a', nodeToOutputsMap: {} };
    const live = (status: string, id = 'r1') => handle.onmessage?.({ jobId: id, data: { executionUUID: id, status } });
    const types = () => events.map((e) => e.type);
    const activeTimers = () => timers.filter((t) => !t.cancelled);
    return { session, events, calls, handle, request, live, types, activeTimers };
}

describe('PartialRunSession', () => {
    it('follows a run to its live final status and closes the watcher', async () => {
        const t = setup();
        await t.session.start(t.request);
        assert.deepEqual(t.types().slice(0, 1), ['started']);
        t.live('RUNNING');
        t.live('FINISHED');
        await flush();
        assert.deepEqual(t.types(), ['started', 'update', 'update']);
        assert.equal(t.handle.closed, 1);
        assert.equal(t.activeTimers().length, 0);
    });

    it('a second final event is ignored', async () => {
        const t = setup();
        await t.session.start(t.request);
        t.live('FINISHED');
        t.handle.onmessage?.({ jobId: 'r1', data: { executionUUID: 'r1', status: 'FAILED' } });
        assert.equal(t.events.filter((e) => e.type === 'update').length, 1);
    });

    it('reports a refused start with the reason and nothing else', async () => {
        const t = setup({ startError: new Error('bad node') });
        assert.equal(await t.session.start(t.request), undefined);
        assert.deepEqual(t.events, [{ type: 'start-failed', message: 'bad node' }]);
    });

    it('recovers a final status published before the subscription through the read after the start', async () => {
        const t = setup({ reads: [{ status: 'FINISHED', workflowSnapshot: { nodes: [], edges: [] }, nodeToOutputMap: {} }] });
        await t.session.start(t.request);
        await flush();
        assert.deepEqual(t.types(), ['started', 'final-read']);
        assert.equal(t.handle.closed, 1);
    });

    it('a failed first read is not fatal', async () => {
        const t = setup({ reads: [new Error('boom')] });
        await t.session.start(t.request);
        await flush();
        assert.deepEqual(t.types(), ['started']);
    });

    it('closing the connection polls until final', async () => {
        const t = setup({ reads: [{ status: 'RUNNING' }, { status: 'RUNNING' }, { status: 'FAILED' }] });
        await t.session.start(t.request);
        t.handle.onclose?.();
        await flush();
        assert.deepEqual(t.types(), ['started', 'final-read']);
        const final = t.events[1];
        assert.equal(final.type === 'final-read' && final.status, 'FAILED');
    });

    it('a quiet period polls, and every update re-arms the timer', async () => {
        const t = setup({ reads: [{ status: 'RUNNING' }] });
        await t.session.start(t.request);
        assert.equal(t.activeTimers().length, 1);
        t.live('RUNNING');
        assert.equal(t.activeTimers().length, 1);
        t.activeTimers()[0].callback();
        await flush();
        assert.deepEqual(t.types().filter((x) => x === 'unconfirmed'), ['unconfirmed']);
    });

    it('a poll that times out leaves the run running and signals unconfirmed', async () => {
        const t = setup({ reads: [{ status: 'RUNNING' }] });
        await t.session.start(t.request);
        t.handle.onclose?.();
        await flush();
        assert.deepEqual(t.types(), ['started', 'unconfirmed']);
        assert.equal(t.handle.closed, 0);
    });

    it('keeps checking after unconfirmed: a later stored final status still ends the run', async () => {
        const t = setup({ reads: [{ status: 'RUNNING' }, { status: 'RUNNING' }, { status: 'RUNNING' }] });
        await t.session.start(t.request);
        t.handle.onclose?.();
        await flush();
        assert.deepEqual(t.types(), ['started', 'unconfirmed']);
        assert.equal(t.activeTimers().length, 1);
        t.activeTimers()[0].callback();
        await flush();
        assert.equal(t.types().filter((x) => x === 'unconfirmed').length, 2);
        assert.equal(t.activeTimers().length, 1);
    });

    it('a live final status after unconfirmed ends the run', async () => {
        const t = setup({ reads: [{ status: 'RUNNING' }] });
        await t.session.start(t.request);
        t.handle.onclose?.();
        await flush();
        t.live('FINISHED');
        assert.equal(t.types().includes('unconfirmed'), true);
        assert.equal(t.types().filter((x) => x === 'update').length, 1);
        assert.equal(t.activeTimers().length, 0);
    });

    it('a poll where every read fails signals unconfirmed', async () => {
        const t = setup({ reads: [new Error('down')] });
        await t.session.start(t.request);
        t.handle.onclose?.();
        await flush();
        assert.ok(t.types().includes('unconfirmed'));
    });

    it('without a live connection the stored run is polled', async () => {
        const t = setup({ watchThrows: true, reads: [{ status: 'CANCELLED' }] });
        await t.session.start(t.request);
        await flush();
        assert.ok(t.types().includes('final-read'));
    });

    it('stop cancels and terminate terminates, without emitting events; errors propagate', async () => {
        const t = setup();
        await t.session.start(t.request);
        await t.session.stop();
        await t.session.terminate();
        assert.ok(t.calls.includes('cancel:r1') && t.calls.includes('terminate:r1'));
        assert.deepEqual(t.types(), ['started']);
        const failing = new PartialRunSession<string>({
            starter: { startPartial: async () => ({ workflowId: 'r2', warnings: [] }) },
            watcher: { watch: () => ({ close() {} }) },
            reader: { readRun: async () => ({ status: 'RUNNING' }) },
            controller: { cancel: async () => { throw new Error('denied'); }, terminate: async () => undefined },
            clock: { sleep: async () => undefined, schedule: () => () => undefined },
            onEvent: () => undefined,
        }, timings);
        await failing.start(t.request);
        await assert.rejects(() => failing.stop(), /denied/);
    });

    it('dispose while the start is pending opens no watcher and reads nothing', async () => {
        let watched = 0;
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        const session = new PartialRunSession<string>({
            starter: { startPartial: async () => { await gate; return { workflowId: 'r1', warnings: [] }; } },
            watcher: { watch: () => { watched++; return { close() {} }; } },
            reader: { readRun: async () => { watched++; return { status: 'RUNNING' }; } },
            controller: { cancel: async () => undefined, terminate: async () => undefined },
            clock: { sleep: async () => undefined, schedule: () => () => undefined },
            onEvent: () => { watched++; },
        }, timings);
        const pending = session.start({ workflow: 'w', targetNodeId: 'a', nodeToOutputsMap: {} });
        session.dispose();
        release();
        await pending;
        await flush();
        assert.equal(watched, 0);
    });

    it('stop before the run started is rejected', async () => {
        const t = setup();
        await assert.rejects(() => t.session.stop(), /not started/);
    });

    it('dispose closes the watcher, stops timers and polling, emits nothing more and never cancels', async () => {
        const t = setup();
        await t.session.start(t.request);
        t.session.dispose();
        assert.equal(t.handle.closed, 1);
        assert.equal(t.activeTimers().length, 0);
        const before = t.events.length;
        t.live('FINISHED');
        await flush();
        assert.equal(t.events.length, before);
        assert.equal(t.calls.some((c) => c.startsWith('cancel') || c.startsWith('terminate')), false);
    });
});
