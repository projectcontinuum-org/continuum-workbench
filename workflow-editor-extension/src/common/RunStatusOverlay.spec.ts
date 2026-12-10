import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { idleRunState, reduceRunState, type EditorRunEvent, type EditorRunState } from './EditorRunState';
import { overlayEdges, overlayNodes } from './RunStatusOverlay';

const apply = (state: EditorRunState, ...events: EditorRunEvent[]) => events.reduce(reduceRunState, state);
const base: EditorRunEvent[] = [
    { type: 'start-requested', targetNodeId: 'a', graphFingerprint: 'g' },
    { type: 'started', runId: 'r1' },
];
const snapshot = {
    nodes: [
        { id: 'a', data: { status: 'BUSY', nodeProgress: { progressPercentage: 40 } } },
        { id: 'loop', data: { status: 'BUSY', iterationCount: 2, maxIterations: 5 } },
        { id: 'c', data: { status: 'NOT_REQUESTED' } },
    ],
    edges: [{ id: 'e1', data: { status: 'DELIVERED' } }, { id: 'e2', data: { status: 'BROKEN' } }],
};
const live = apply(idleRunState, ...base, { type: 'update', update: { executionUUID: 'r1', status: 'RUNNING', workflow: snapshot } });

const displayNodes = (): Array<{ id: string; position?: { x: number; y: number }; data: any }> => [
    { id: 'a', position: { x: 1, y: 2 }, data: { title: 'A' } },
    { id: 'loop', data: { title: 'L' } },
    { id: 'c', data: { title: 'C' } },
    { id: 'unknown', data: { title: 'U', status: 'SUCCESS' } },
];

describe('overlayNodes', () => {
    it('puts status, progress and loop counters on nodes present in the snapshot', () => {
        const nodes = overlayNodes(displayNodes(), live);
        assert.equal(nodes[0].data.status, 'BUSY');
        assert.deepEqual(nodes[0].data.nodeProgress, { progressPercentage: 40 });
        assert.equal(nodes[0].data.title, 'A');
        assert.deepEqual(nodes[0].position, { x: 1, y: 2 });
        assert.equal(nodes[1].data.iterationCount, 2);
        assert.equal(nodes[1].data.maxIterations, 5);
        assert.equal(nodes[2].data.status, 'NOT_REQUESTED');
    });

    it('leaves ids missing from the snapshot as they are', () => {
        const input = displayNodes();
        assert.equal(overlayNodes(input, live)[3], input[3]);
    });

    it('never mutates its input and adds nothing when idle', () => {
        const input = displayNodes();
        const copy = JSON.parse(JSON.stringify(input));
        overlayNodes(input, live);
        assert.deepEqual(input, copy);
        assert.deepEqual(overlayNodes(input, idleRunState), input);
        assert.deepEqual(overlayNodes(input, apply(idleRunState, ...base)), input);
    });

    it('survives edits: the overlay comes from the run state, so changed canvas nodes still get statuses', () => {
        const edited = displayNodes().map((node) => ({ ...node, data: { ...node.data, properties: { changed: true } } }));
        assert.equal(overlayNodes(edited, live)[0].data.status, 'BUSY');
    });

    it('skips reset nodes and keeps the previous run visible while a new one starts', () => {
        const ended = apply(live, { type: 'update', update: { executionUUID: 'r1', status: 'FINISHED', workflow: snapshot } });
        const reset = apply(ended, { type: 'reset', nodeIds: ['a'] });
        const nodes = overlayNodes(displayNodes(), reset);
        assert.equal(nodes[0].data.status, undefined);
        assert.equal(nodes[2].data.status, 'NOT_REQUESTED');
        const starting = apply(ended, { type: 'start-requested', targetNodeId: 'c', graphFingerprint: 'g2' });
        assert.equal(overlayNodes(displayNodes(), starting)[0].data.status, 'BUSY');
    });
});

describe('overlayEdges', () => {
    it('sets edge status from the snapshot and keeps other edges', () => {
        const edges: Array<{ id: string; source: string; data?: any }> = [{ id: 'e1', source: 'a', data: undefined }, { id: 'e2', source: 'a' }, { id: 'e3', source: 'a' }];
        const result = overlayEdges(edges, live);
        assert.equal(result[0].data?.status, 'DELIVERED');
        assert.equal(result[1].data?.status, 'BROKEN');
        assert.equal(result[2], edges[2]);
        assert.equal((edges[1] as any).data, undefined);
    });

    it('hides the status of edges leaving a reset node', () => {
        const ended = apply(live, { type: 'update', update: { executionUUID: 'r1', status: 'FINISHED', workflow: snapshot } });
        const reset = apply(ended, { type: 'reset', nodeIds: ['a'] });
        const edges: Array<{ id: string; source: string; data?: any }> = [{ id: 'e1', source: 'a' }];
        assert.equal(overlayEdges(edges, reset)[0], edges[0]);
    });
});
