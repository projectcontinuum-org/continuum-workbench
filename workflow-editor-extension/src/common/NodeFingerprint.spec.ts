import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { graphFingerprint, nodeFingerprints, stableStringify, type FingerprintGraph } from './NodeFingerprint';

type N = FingerprintGraph['nodes'][number] & Record<string, unknown>;
interface MutableGraph { nodes: N[]; edges: Array<ReturnType<typeof edge>>; }

function node(id: string, extra: Partial<N> & { data?: N['data'] } = {}): N {
    return {
        id,
        type: 'BaseNode',
        position: { x: 0, y: 0 },
        data: { nodeModel: `model.${id}`, properties: { a: 1 }, inputs: { in: {} }, outputs: { out: {} } },
        ...extra,
    } as N;
}

function edge(source: string, target: string, sourceHandle = 'out', targetHandle = 'in') {
    return { id: `${source}-${target}`, source, target, sourceHandle, targetHandle };
}

function chain(): MutableGraph {
    return { nodes: [node('a'), node('b'), node('c')], edges: [edge('a', 'b'), edge('b', 'c')] };
}

describe('stableStringify', () => {
    it('ignores key order and drops undefined members', () => {
        assert.equal(stableStringify({ b: 1, a: [2, { d: 1, c: undefined }] }), stableStringify({ a: [2, { d: 1 }], b: 1 }));
    });
});

describe('nodeFingerprints', () => {
    it('is stable and distinguishes nodes', () => {
        const first = nodeFingerprints(chain());
        const second = nodeFingerprints(chain());
        assert.deepEqual([...first], [...second]);
        assert.notEqual(first.get('a'), first.get('b'));
    });

    it('changes for the node and its descendants only when an ancestor property changes', () => {
        const before = nodeFingerprints(chain());
        const graph = chain();
        graph.nodes[1] = node('b', { data: { nodeModel: 'model.b', properties: { a: 2 }, inputs: { in: {} }, outputs: { out: {} } } });
        const after = nodeFingerprints(graph);
        assert.equal(after.get('a'), before.get('a'));
        assert.notEqual(after.get('b'), before.get('b'));
        assert.notEqual(after.get('c'), before.get('c'));
    });

    it('changes on retry options, port ids, model, parent and incoming edge changes', () => {
        const base = nodeFingerprints(chain()).get('b');
        const variants: Array<(graph: MutableGraph) => void> = [
            (graph) => { graph.nodes[1] = node('b', { data: { ...graph.nodes[1].data, retryOptions: { maximumAttempts: 3 } } }); },
            (graph) => { graph.nodes[1] = node('b', { data: { ...graph.nodes[1].data, outputs: { out: {}, other: {} } } }); },
            (graph) => { graph.nodes[1] = node('b', { data: { ...graph.nodes[1].data, nodeModel: 'other' } }); },
            (graph) => { graph.nodes[1] = node('b', { parentId: 'loop' }); },
            (graph) => { graph.edges[0] = edge('a', 'b', 'out2'); },
            (graph) => { graph.edges[0] = edge('a', 'b', 'out', 'in2'); },
            (graph) => { graph.edges.shift(); },
        ];
        for (const mutate of variants) {
            const graph = chain();
            mutate(graph);
            assert.notEqual(nodeFingerprints(graph).get('b'), base);
        }
    });

    it('ignores position, selection, size, collapsed and run status', () => {
        const before = nodeFingerprints(chain());
        const graph = chain();
        graph.nodes[0] = {
            ...graph.nodes[0],
            position: { x: 99, y: 5 },
            width: 300,
            height: 200,
            selected: true,
            data: { ...graph.nodes[0].data, collapsed: true, status: 'SUCCESS', nodeProgress: { progressPercentage: 50 }, iterationCount: 3 },
        } as N;
        assert.deepEqual([...nodeFingerprints(graph)], [...before]);
    });

    it('does not change a node when an unrelated sibling branch changes', () => {
        const graph: MutableGraph = {
            nodes: [node('a'), node('b'), node('x')],
            edges: [edge('a', 'b')],
        };
        const before = nodeFingerprints(graph);
        graph.nodes[2] = node('x', { data: { nodeModel: 'changed' } });
        assert.equal(nodeFingerprints(graph).get('b'), before.get('b'));
    });

    it('gives loop members the fingerprint of their loop', () => {
        const graph: MutableGraph = {
            nodes: [node('loop', { type: 'Loop' }), node('m', { parentId: 'loop' })],
            edges: [],
        };
        const before = nodeFingerprints(graph).get('m');
        graph.nodes[0] = node('loop', { type: 'Loop', data: { nodeModel: 'loop', properties: { condition: 'x' } } });
        assert.notEqual(nodeFingerprints(graph).get('m'), before);
    });

    it('does not hang on a cyclic graph and stays small on deep diamonds', () => {
        const cyclic: MutableGraph = { nodes: [node('a'), node('b')], edges: [edge('a', 'b'), edge('b', 'a')] };
        assert.equal(nodeFingerprints(cyclic).size, 2);
        const nodes: N[] = [node('s')];
        const edges: Array<ReturnType<typeof edge>> = [];
        let previous = ['s'];
        for (let level = 0; level < 40; level++) {
            const left = `l${level}`;
            const right = `r${level}`;
            nodes.push(node(left), node(right));
            previous.forEach((p) => edges.push(edge(p, left), edge(p, right)));
            previous = [left, right];
        }
        const fingerprints = nodeFingerprints({ nodes, edges });
        assert.ok((fingerprints.get('l39') ?? '').length < 40);
    });
});

describe('graphFingerprint', () => {
    it('changes with the id set and with definitions, not with positions', () => {
        const base = graphFingerprint(chain());
        const moved = chain();
        moved.nodes[0] = node('a', { position: { x: 5, y: 5 } });
        assert.equal(graphFingerprint(moved), base);
        const fewer = chain();
        fewer.nodes.pop();
        fewer.edges.pop();
        assert.notEqual(graphFingerprint(fewer), base);
    });
});
