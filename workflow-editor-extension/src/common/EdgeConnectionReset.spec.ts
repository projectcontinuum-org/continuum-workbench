import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { targetsOfAddedEdges } from './EdgeDeletion';
import { resetScopeOfAll } from './PartialRunScope';

const n = (id: string, extra: Record<string, unknown> = {}): any => ({ id, type: 'BaseNode', ...extra });
const e = (source: string, target: string): any => ({ source, target, sourceHandle: 'out', targetHandle: 'in' });
/** a -> b -> c, x unrelated, loop L{m1} -> t */
const graph: any = {
    nodes: [n('a'), n('b'), n('c'), n('x'), n('L', { type: 'Loop' }), n('m1', { parentId: 'L' }), n('t')],
    edges: [e('a', 'b'), e('b', 'c'), e('L', 't')],
};
const ids = new Set<string>(graph.nodes.map((x: any) => x.id));
const scope = (added: any[]) => [...resetScopeOfAll(targetsOfAddedEdges(added, graph.edges, ids), graph)].sort();

describe('which nodes connecting an edge resets', () => {
    it('resets the target and everything after it; upstream and unrelated nodes are untouched', () => {
        assert.deepEqual(scope([e('x', 'b')]), ['b', 'c']);
    });
    it('a loop (or loop member) target resets the whole loop unit and what follows it', () => {
        assert.deepEqual(scope([e('x', 'L')]), ['L', 'm1', 't']);
        assert.deepEqual(scope([e('x', 'm1')]), ['L', 'm1', 't']);
    });
    it('a connection that already exists, or has no endpoint, changes nothing', () => {
        assert.deepEqual(targetsOfAddedEdges([e('a', 'b')], graph.edges, ids), []);
        assert.deepEqual(targetsOfAddedEdges([{ source: null, target: 'b' }], graph.edges, ids), []);
        assert.deepEqual(targetsOfAddedEdges([], graph.edges, ids), []);
    });
    it('pasted edges only count when they end in a node that existed before the paste', () => {
        const pasted = [e('p1', 'p2'), e('p1', 'c')];
        assert.deepEqual(targetsOfAddedEdges(pasted, graph.edges, ids), ['c']);
        assert.deepEqual(targetsOfAddedEdges([e('p1', 'p2')], graph.edges, ids), []);
    });
    it('several new connections union their scopes', () => {
        assert.deepEqual(scope([e('x', 'c'), e('a', 'L')]), ['L', 'c', 'm1', 't']);
    });
});
