import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { idleRunState, reduceRunState, type EditorRunEvent } from './EditorRunState';
import { mergeRunDisplay } from './MergedRunDisplay';
import { record } from './PartialRunCache';
import { emptyCache } from './PartialRunCache';
import type { FingerprintGraph } from './NodeFingerprint';

const n = (id: string) => ({ id, type: 'BaseNode', position: { x: 0, y: 0 }, data: { nodeModel: `m.${id}`, properties: {}, outputs: { out: {} } } });
const graph: FingerprintGraph = { nodes: [n('a'), n('b')], edges: [{ source: 'a', target: 'b', sourceHandle: 'out', targetHandle: 'in' }] };
const out = () => ({ out: { status: 'SUCCESS', data: { location: 'opaque://x' } } });
const progress = { stageStatus: { load: 'COMPLETED' }, totalDurationMs: 900 };
const cache = record(emptyCache, {
    graph, targetNodeId: 'a', nodeStatuses: { a: 'SUCCESS' }, nodeToOutputsMap: { a: out() }, nodeRunData: { a: { nodeProgress: progress, iterationCount: 3, maxIterations: 10 } }, runId: 'r1',
});
const dataOf = (state: ReturnType<typeof mergeRunDisplay>['state'], id: string) => {
    const run = state.kind === 'ended' || state.kind === 'running' ? state : state.kind === 'starting' ? state.previous : undefined;
    return run?.snapshot?.nodes.find((node) => node.id === id)?.data;
};

describe('stage progress of reused nodes on the canvas', () => {
    it('a cached node outside the latest run keeps the progress it had when it ran', () => {
        const shown = mergeRunDisplay(idleRunState, cache, graph).state;
        assert.deepEqual(dataOf(shown, 'a')?.nodeProgress, progress);
        assert.equal(dataOf(shown, 'a')?.iterationCount, 3);
        assert.equal(dataOf(shown, 'a')?.maxIterations, 10);
        assert.equal(dataOf(shown, 'a')?.status, 'SUCCESS');
    });

    it('a node reused by a run that reports no progress for it still shows the earlier progress', () => {
        const events: EditorRunEvent[] = [
            { type: 'start-requested', targetNodeId: 'b', graphFingerprint: 'g' },
            { type: 'started', runId: 'r2' },
            { type: 'update', update: { executionUUID: 'r2', status: 'RUNNING', workflow: { nodes: [{ id: 'a', data: { status: 'SUCCESS' } }, { id: 'b', data: { status: 'BUSY' } }], edges: [] } } },
        ];
        const state = events.reduce(reduceRunState, idleRunState);
        const shown = mergeRunDisplay(state, cache, graph, new Set(['a'])).state;
        assert.deepEqual(dataOf(shown, 'a')?.nodeProgress, progress);
        assert.equal(dataOf(shown, 'a')?.iterationCount, 3);
        assert.equal(dataOf(shown, 'b')?.nodeProgress, undefined);
    });

    it('a node that runs again shows its own live progress, never the old one', () => {
        const live = { stageStatus: { load: 'IN_PROGRESS' } };
        const events: EditorRunEvent[] = [
            { type: 'start-requested', targetNodeId: 'a', graphFingerprint: 'g' },
            { type: 'started', runId: 'r2' },
            { type: 'update', update: { executionUUID: 'r2', status: 'RUNNING', workflow: { nodes: [{ id: 'a', data: { status: 'BUSY', nodeProgress: live } }], edges: [] } } },
        ];
        const shown = mergeRunDisplay(events.reduce(reduceRunState, idleRunState), cache, graph, new Set()).state;
        assert.deepEqual(dataOf(shown, 'a')?.nodeProgress, live);
    });

    it('an edited node shows no stored progress', () => {
        const edited: FingerprintGraph = { nodes: [{ ...n('a'), data: { ...n('a').data, properties: { v: 2 } } }, n('b')], edges: graph.edges };
        assert.equal(dataOf(mergeRunDisplay(idleRunState, cache, edited).state, 'a')?.nodeProgress, undefined);
    });
});
