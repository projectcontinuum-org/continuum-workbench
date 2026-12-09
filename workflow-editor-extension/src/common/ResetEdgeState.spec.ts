import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { idleRunState, reduceRunState, type EndedRun } from './EditorRunState';
import { edgeWithoutRunFields, withoutRunFieldsOfEdges } from './NodeRunData';
import { overlayEdges } from './RunStatusOverlay';
import { mergeRunDisplay } from './MergedRunDisplay';
import { emptyCache, evict, record } from './PartialRunCache';
import { resetScope } from './PartialRunScope';
import { serializeWorkflowFile } from './WorkflowFileFormat';

const node = (id: string) => ({ id, type: 'BaseNode', position: { x: 0, y: 0 }, data: { nodeModel: `m.${id}`, properties: {}, outputs: { out: {} } } });
const edge = (source: string, target: string, extra: Record<string, unknown> = {}, sourceHandle = 'out'): any =>
    ({ id: `${source}-${target}`, type: 'BaseEdge', source, target, sourceHandle, targetHandle: 'in', ...extra });
const ok = () => ({ out: { status: 'SUCCESS', data: { location: 'opaque://x' } } });

/** a -> b -> c -> d, a side edge a -> x; every edge carries run state, as a finished run leaves it */
const run = (status = 'DELIVERED') => ({ animated: true, data: { status } });
const edges = () => [edge('a', 'b', run()), edge('b', 'c', run()), edge('c', 'd', run()), edge('a', 'x', run())];
const nodes = () => ['a', 'b', 'c', 'd', 'x'].map(node);
const graph = (): any => ({ nodes: nodes(), edges: edges() });
const statusOf = (list: ReadonlyArray<{ id?: string; data?: any }>, id: string) => list.find((e) => e.id === id)?.data?.status;

function endedRun(): EndedRun {
    return {
        kind: 'ended', runId: 'r1', status: 'SUCCESS', targetNodeId: 'd', graphFingerprint: 'g', clearedNodeIds: new Set(),
        snapshot: { nodes: nodes().map((n) => ({ id: n.id, data: { status: 'SUCCESS' } })), edges: edges().map((e) => ({ id: e.id, data: { status: 'DELIVERED' } })) },
        outputs: {},
    };
}

describe('edge run state of a reset scope', () => {
    const scope = resetScope('b', graph());

    it('an edge whose source is reset loses its status and animation, whatever else it carries', () => {
        const cleaned = edgeWithoutRunFields(edge('b', 'c', { animated: true, data: { status: 'BROKEN', note: 1 }, style: { stroke: 'red' } }), true);
        assert.equal('animated' in cleaned, false);
        assert.deepEqual(cleaned.data, { note: 1 });
        assert.deepEqual(cleaned.style, { stroke: 'red' });
        assert.equal('data' in edgeWithoutRunFields(edge('b', 'c', run()), true), false);
    });

    it('an edge from a node that keeps its result keeps its status and loses only the animation', () => {
        const after = withoutRunFieldsOfEdges(edges(), scope);
        const ab = after.find((e) => e.id === 'a-b')!;
        assert.equal('animated' in ab, false);
        assert.equal(ab.data?.status, 'DELIVERED');
    });

    it('every edge leaving the scope is cleared and unrelated edges are untouched', () => {
        const after = withoutRunFieldsOfEdges(edges(), scope);
        for (const id of ['b-c', 'c-d']) {
            const e = after.find((x) => x.id === id)!;
            assert.equal('animated' in e, false);
            assert.equal(e.data, undefined);
            assert.equal(e.type, 'BaseEdge');
        }
        const side = after.find((e) => e.id === 'a-x')!;
        assert.equal(side.animated, true);
        assert.equal(side.data?.status, 'DELIVERED');
    });

    it('keeps the same array when no edge carries run state', () => {
        const clean = [edge('a', 'b'), edge('b', 'c')];
        assert.equal(withoutRunFieldsOfEdges(clean, scope), clean);
    });

    it('the ended run keeps no status for the edges leaving a reset node', () => {
        const after = reduceRunState(endedRun(), { type: 'reset', nodeIds: [...scope], edgeIds: ['b-c', 'c-d'] }) as EndedRun;
        assert.equal(statusOf(after.snapshot!.edges, 'b-c'), undefined);
        assert.equal(statusOf(after.snapshot!.edges, 'c-d'), undefined);
        assert.equal(statusOf(after.snapshot!.edges, 'a-b'), 'DELIVERED');
        assert.equal(statusOf(after.snapshot!.edges, 'a-x'), 'DELIVERED');
    });

    it('the canvas shows a reset node\'s surroundings as never run, even over data kept in the workflow', () => {
        const state = reduceRunState(endedRun(), { type: 'reset', nodeIds: [...scope], edgeIds: ['b-c', 'c-d'] });
        const shown = overlayEdges(edges(), state);
        const byId = (id: string) => shown.find((e) => e.id === id)!;
        assert.equal(byId('b-c').data, undefined);
        assert.equal(byId('b-c').animated, undefined);
        assert.equal(byId('c-d').data, undefined);
        // from the node that keeps its result: status stays, animation goes
        assert.equal(byId('a-b').data?.status, 'DELIVERED');
        assert.equal(byId('a-b').animated, undefined);
        assert.equal(byId('a-x').data?.status, 'DELIVERED');
    });

    it('the saved file has no run state on the scope\'s edges and no result for the scope', () => {
        const g = graph();
        const cache = record(emptyCache, {
            graph: g, targetNodeId: 'd', runId: 'r1',
            nodeStatuses: { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS', d: 'SUCCESS' },
            nodeToOutputsMap: { a: ok(), b: ok(), c: ok(), d: ok() },
        });
        const workflow = { version: 1, name: 'w', active: false, nodes: g.nodes, edges: withoutRunFieldsOfEdges(g.edges, scope) };
        const written = JSON.parse(serializeWorkflowFile(workflow, evict(cache, scope)));
        assert.deepEqual(Object.keys(written.nodeToOutputsMap), ['a']);
        const edgeOf = (id: string) => written.workflow.edges.find((e: any) => e.id === id);
        assert.equal(edgeOf('b-c').data, undefined);
        assert.equal(edgeOf('b-c').animated, undefined);
        assert.equal(edgeOf('a-b').animated, undefined);
    });
});

describe('edges of cached nodes outside the latest run', () => {
    const g: any = { nodes: nodes(), edges: [edge('a', 'b'), edge('a', 'x', {}, 'missing')] };
    const cache = record(emptyCache, { graph: g, targetNodeId: 'a', runId: 'r1', nodeStatuses: { a: 'SUCCESS' }, nodeToOutputsMap: { a: ok() } });

    it('keep a delivered or broken look from the cached result', () => {
        const shown = mergeRunDisplay(idleRunState, cache, g).state;
        assert.ok(shown.kind === 'ended' && shown.snapshot);
        assert.equal(statusOf(shown.snapshot!.edges, 'a-b'), 'DELIVERED');
        assert.equal(statusOf(shown.snapshot!.edges, 'a-x'), 'BROKEN');
        const overlay = overlayEdges(g.edges, shown);
        assert.equal(overlay.find((e) => e.id === 'a-b')!.data?.status, 'DELIVERED');
        assert.equal(overlay.find((e) => e.id === 'a-x')!.data?.status, 'BROKEN');
    });

    it('lose it once the node is reset', () => {
        const after = evict(cache, ['a']);
        assert.equal(mergeRunDisplay(idleRunState, after, g).state.kind, 'idle');
    });
});
