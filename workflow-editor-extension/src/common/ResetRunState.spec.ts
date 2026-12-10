import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { reduceRunState, type EditorRunState, type EndedRun } from './EditorRunState';
import { NODE_RUN_FIELDS, withoutRunFields, withoutRunFieldsOf } from './NodeRunData';
import { overlayNodes } from './RunStatusOverlay';
import { canReset, nodeHasOutputs, nodeRunStatus, previewSource } from './NodePlayPresentation';
import { resetScope } from './PartialRunScope';
import { emptyCache, evict, record } from './PartialRunCache';
import { restoreRunCache, serializeWorkflowFile, parseWorkflowFile } from './WorkflowFileFormat';

const progress = { progressPercentage: 100, message: 'done', stageStatus: { s: 'COMPLETED' }, stageDurationMs: 5, totalDurationMs: 9 };
const runFields = { status: 'SUCCESS', nodeProgress: progress, iterationCount: 3, maxIterations: 10 };
const definition = { nodeModel: 'm', title: 'T', subTitle: 'S', icon: '<svg/>', properties: { v: 1 }, outputs: { out: {} }, collapsed: false };
const node = (id: string, extra: Record<string, unknown> = {}, type = 'BaseNode') => ({
    id, type, position: { x: 1, y: 2 }, width: 100, height: 50, data: { ...definition, ...extra },
});
const e = (source: string, target: string) => ({ id: `${source}-${target}`, source, target, sourceHandle: 'out', targetHandle: 'in' });
const ok = () => ({ status: 'SUCCESS', data: { location: 'opaque://' } });

/** a -> b -> c -> d, with b carrying leaked run fields in its stored data; x is unrelated */
const nodes = () => [node('a'), node('b', runFields), node('c'), node('d'), node('x')];
const graph = () => ({ nodes: nodes(), edges: [e('a', 'b'), e('b', 'c'), e('c', 'd')] });

function endedRun(): EndedRun {
    return {
        kind: 'ended', runId: 'r1', status: 'SUCCESS', targetNodeId: 'd', graphFingerprint: 'g', clearedNodeIds: new Set(),
        snapshot: { nodes: ['a', 'b', 'c', 'd', 'x'].map((id) => ({ id, data: { ...definition, ...runFields } })), edges: [] },
        outputs: Object.fromEntries(['a', 'b', 'c', 'd', 'x'].map((id) => [id, { out: ok() }])),
    };
}

describe('Reset clears the whole run state of a node', () => {
    const scope = resetScope('b', graph());
    const after = reduceRunState(endedRun(), { type: 'reset', nodeIds: [...scope] }) as EndedRun;
    const byId = (id: string) => after.snapshot!.nodes.find((n) => n.id === id)!.data!;

    it('has the scope of the existing Reset: the node and everything below it', () => {
        assert.deepEqual([...scope].sort(), ['b', 'c', 'd']);
    });

    it('removes every run field of the node and of each downstream node from the snapshot', () => {
        for (const id of ['b', 'c', 'd']) {
            for (const field of NODE_RUN_FIELDS) {
                assert.equal(field in byId(id), false, `${id}.${field}`);
            }
        }
    });

    it('leaves definition fields of reset nodes and run fields of other nodes alone', () => {
        for (const id of ['b', 'c', 'd']) {
            assert.deepEqual(byId(id), definition);
        }
        assert.deepEqual(byId('a'), { ...definition, ...runFields });
        assert.deepEqual(byId('x'), { ...definition, ...runFields });
    });

    it('drops the outputs and makes the node look never run to every reader of the state', () => {
        for (const id of ['b', 'c', 'd']) {
            assert.equal(nodeRunStatus(id, after), undefined);
            assert.equal(nodeHasOutputs(id, after), false);
            assert.equal(canReset(id, after), false);
            assert.equal(id in (previewSource(after)?.nodeToOutputsMap ?? {}), false);
        }
        assert.equal(canReset('a', after), true);
        assert.equal(previewSource(after)?.snapshot.nodes.find((n) => n.id === 'c')?.data?.nodeProgress, undefined);
    });

    it('is not touched by a state that is not an ended run', () => {
        const idle: EditorRunState = { kind: 'idle' };
        assert.equal(reduceRunState(idle, { type: 'reset', nodeIds: ['b'] }), idle);
    });

    it('clears loop counters and the run message of a loop and its members', () => {
        const loopNodes = [node('L', { iterationCount: 4, maxIterations: 8, nodeProgress: { progressPercentage: 50, message: 'iteration 4' } }, 'Loop'),
            { ...node('m', runFields), parentId: 'L' }];
        const state: EndedRun = { ...endedRun(), snapshot: { nodes: loopNodes.map((n) => ({ id: n.id, data: n.data })), edges: [] }, outputs: {} };
        const reset = reduceRunState(state, { type: 'reset', nodeIds: ['L', 'm'] }) as EndedRun;
        for (const n of reset.snapshot!.nodes) {
            assert.deepEqual(n.data, definition);
        }
    });
});

describe('Reset and the canvas', () => {
    it('shows a reset node as never run even when its stored data holds run fields', () => {
        const shown = overlayNodes(graph().nodes, reduceRunState(endedRun(), { type: 'reset', nodeIds: ['b'] }));
        const b = shown.find((n) => n.id === 'b')!;
        assert.deepEqual(b.data, definition);
        assert.equal(b.position.x, 1);
        assert.equal(b.width, 100);
        assert.equal((shown.find((n) => n.id === 'a')!.data as any).status, 'SUCCESS');
    });

    it('withoutRunFieldsOf strips only the given nodes and keeps the same array when nothing changes', () => {
        const all = nodes();
        const stripped = withoutRunFieldsOf(all, new Set(['b', 'x']));
        assert.deepEqual(stripped.find((n) => n.id === 'b')!.data, definition);
        assert.equal(stripped.find((n) => n.id === 'a'), all[0]);
        assert.equal(withoutRunFieldsOf(all, new Set(['a', 'c'])), all);
    });

    it('withoutRunFields never changes definition fields and keeps the object when there is nothing to remove', () => {
        const clean = { ...definition };
        assert.equal(withoutRunFields(clean), clean);
        assert.deepEqual(withoutRunFields({ ...definition, ...runFields }), definition);
    });
});

describe('Reset and the saved file', () => {
    const cacheOf = (g: ReturnType<typeof graph>) => record(emptyCache, {
        graph: g, targetNodeId: 'd', runId: 'r1',
        nodeStatuses: { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS', d: 'SUCCESS' },
        nodeToOutputsMap: { a: { out: ok() }, b: { out: ok() }, c: { out: ok() }, d: { out: ok() } },
        nodeRunData: { b: { nodeProgress: progress }, c: { nodeProgress: progress } },
    });

    it('writes neither the results nor the run fields of a reset node and its downstream nodes', () => {
        const g = graph();
        const scope = resetScope('b', g);
        const workflow = { version: 1, name: 'w', active: false, nodes: withoutRunFieldsOf(g.nodes, scope), edges: g.edges };
        const text = serializeWorkflowFile(workflow, evict(cacheOf(g), scope));
        const written = JSON.parse(text);
        assert.deepEqual(Object.keys(written.nodeToOutputsMap), ['a']);
        for (const id of ['b', 'c', 'd']) {
            const data = written.workflow.nodes.find((n: any) => n.id === id).data;
            for (const field of NODE_RUN_FIELDS) assert.equal(field in data, false, `${id}.${field}`);
            assert.deepEqual(data, definition);
        }
    });

    it('restores no result for a reset node when the file is opened again', () => {
        const g = graph();
        const scope = resetScope('c', g);
        const parsed = parseWorkflowFile(serializeWorkflowFile({ ...g, nodes: withoutRunFieldsOf(g.nodes, scope) }, evict(cacheOf(g), scope)));
        assert.deepEqual([...restoreRunCache(parsed.storedRunCache, parsed.workflow).entries.keys()].sort(), ['a', 'b']);
    });
});
