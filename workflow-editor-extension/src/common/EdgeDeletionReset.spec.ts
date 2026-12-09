import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { targetsOfRemovedEdges } from './EdgeDeletion';
import { resetScopeOfAll } from './PartialRunScope';
import { withoutRunFieldsOf, withoutRunFieldsOfEdges } from './NodeRunData';
import { idleRunState, reduceRunState, type EndedRun } from './EditorRunState';
import { emptyCache, evict, record } from './PartialRunCache';
import { serializeWorkflowFile } from './WorkflowFileFormat';

const run = { status: 'SUCCESS', nodeProgress: { totalDurationMs: 5 }, iterationCount: 2, maxIterations: 4 };
const n = (id: string, extra: Record<string, unknown> = {}, status: string = 'SUCCESS'): any =>
    ({ id, type: 'BaseNode', position: { x: 0, y: 0 }, ...extra, data: { nodeModel: `m.${id}`, title: id, properties: {}, inputs: { in: {} }, outputs: { out: {} }, ...run, status } });
const loopN = (id: string): any => ({ ...n(id), type: 'Loop' });
const e = (source: string, target: string): any =>
    ({ id: `${source}-${target}`, source, target, sourceHandle: 'out', targetHandle: 'in', animated: true, data: { status: 'DELIVERED' } });
const ok = () => ({ out: { status: 'SUCCESS', data: { location: 'opaque://x' } } });

/** a -> b -> c -> d, a -> x ; loop L{m1 -> m2} fed by c, L -> t */
const graph: any = {
    nodes: [n('a'), n('b'), n('c'), n('d'), n('x', {}, 'NOT_REQUESTED'), loopN('L'), n('m1', { parentId: 'L' }), n('m2', { parentId: 'L' }), n('t')],
    edges: [e('a', 'b'), e('b', 'c'), e('c', 'd'), e('a', 'x'), e('c', 'm1'), e('m1', 'm2'), e('m2', 't')],
};

describe('which nodes an edge deletion resets', () => {
    it('one deleted edge resets its target and everything after it, not the source side', () => {
        const targets = targetsOfRemovedEdges(graph.edges, new Set(['b-c']), new Set());
        assert.deepEqual(targets, ['c']);
        assert.deepEqual([...resetScopeOfAll(targets, graph)].sort(), ['L', 'c', 'd', 'm1', 'm2', 't']);
    });

    it('an edge into a node that was NOT_REQUESTED resets it the same way', () => {
        const targets = targetsOfRemovedEdges(graph.edges, new Set(['a-x']), new Set());
        assert.deepEqual([...resetScopeOfAll(targets, graph)], ['x']);
    });

    it('an edge inside a loop resets the whole loop and what follows it, but not the nodes before it', () => {
        const targets = targetsOfRemovedEdges(graph.edges, new Set(['m1-m2']), new Set());
        assert.deepEqual([...resetScopeOfAll(targets, graph)].sort(), ['L', 'm1', 'm2', 't']);
    });

    it('several deleted edges union their scopes', () => {
        const targets = targetsOfRemovedEdges(graph.edges, new Set(['a-x', 'c-d']), new Set());
        assert.deepEqual([...resetScopeOfAll(targets, graph)].sort(), ['d', 'x']);
    });

    it('an edge that vanishes only with its deleted node is not counted; surviving edges of the same action are', () => {
        // b is deleted (taking a-b and b-c with it); c-d is removed explicitly
        const targets = targetsOfRemovedEdges(graph.edges, new Set(['a-b', 'b-c', 'c-d']), new Set(['b']));
        assert.deepEqual(targets, ['d']);
    });
});

describe('what the reset leaves behind after an edge deletion', () => {
    const targets = targetsOfRemovedEdges(graph.edges, new Set(['b-c']), new Set());
    const scope = resetScopeOfAll(targets, graph);
    const remainingEdges = graph.edges.filter((x: any) => x.id !== 'b-c');
    const nodes = withoutRunFieldsOf(graph.nodes, scope) as any[];
    const edges = withoutRunFieldsOfEdges(remainingEdges, scope) as any[];
    const dataOf = (id: string) => nodes.find((x) => x.id === id).data;

    it('nodes in the scope lose every run field and keep their definition; others are untouched', () => {
        for (const id of ['c', 'd', 'L', 'm1', 'm2', 't']) {
            const d = dataOf(id);
            for (const field of ['status', 'nodeProgress', 'iterationCount', 'maxIterations']) assert.equal(field in d, false, `${id}.${field}`);
            assert.equal(d.title, id);
            assert.deepEqual(d.outputs, { out: {} });
        }
        assert.equal(dataOf('a').status, 'SUCCESS');
        assert.equal(dataOf('b').iterationCount, 2);
        assert.equal(dataOf('x').status, 'NOT_REQUESTED');
    });

    it('edge run state follows the reset rules; edges from the kept side keep their status', () => {
        const byId = (id: string) => edges.find((x) => x.id === id);
        assert.equal(byId('c-d').data, undefined);
        assert.equal('animated' in byId('c-d'), false);
        assert.equal(byId('a-b').data.status, 'DELIVERED');
        assert.equal(byId('a-b').animated, true);
    });

    it('the ended run and the saved file keep nothing for the reset scope', () => {
        const ended: EndedRun = {
            kind: 'ended', runId: 'r1', status: 'SUCCESS', targetNodeId: 't', graphFingerprint: 'g', clearedNodeIds: new Set(),
            snapshot: { nodes: graph.nodes.map((x: any) => ({ id: x.id, data: { status: 'SUCCESS' } })), edges: graph.edges.map((x: any) => ({ id: x.id, data: { status: 'DELIVERED' } })) },
            outputs: {},
        };
        const edgeIds = remainingEdges.filter((x: any) => scope.has(x.source)).map((x: any) => x.id);
        const after = reduceRunState(ended, { type: 'reset', nodeIds: [...scope], edgeIds }) as EndedRun;
        assert.equal(after.snapshot!.nodes.find((x) => x.id === 'd')!.data?.status, undefined);
        assert.equal(after.snapshot!.nodes.find((x) => x.id === 'a')!.data?.status, 'SUCCESS');
        assert.equal(after.snapshot!.edges.find((x) => x.id === 'c-d')!.data?.status, undefined);
        assert.equal(reduceRunState(idleRunState, { type: 'reset', nodeIds: [...scope] }), idleRunState);

        const cache = record(emptyCache, {
            graph, targetNodeId: 'd', runId: 'r1', nodeStatuses: { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS' },
            nodeToOutputsMap: { a: ok(), b: ok(), c: ok() },
        });
        const file = JSON.parse(serializeWorkflowFile({ version: 1, name: 'w', active: false, nodes, edges } as any, evict(cache, scope)));
        assert.deepEqual(Object.keys(file.nodeToOutputsMap).sort(), ['a', 'b']);
        assert.equal(JSON.stringify(file.workflow.nodes.filter((x: any) => scope.has(x.id))).includes('nodeProgress'), false);
        assert.equal(file.workflow.edges.find((x: any) => x.id === 'c-d').data, undefined);
    });
});
