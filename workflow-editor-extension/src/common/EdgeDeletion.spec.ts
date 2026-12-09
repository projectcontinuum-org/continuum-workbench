import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasDeletableSelection, selectedEdgeIds, withoutEdgeIds } from './EdgeDeletion';
import { emptyCache, record, select } from './PartialRunCache';
import { resultlessAncestorViolations } from './RunResultInvariant';
import { nodeFingerprints } from './NodeFingerprint';

const n = (id: string) => ({ id, type: 'BaseNode', position: { x: 0, y: 0 }, data: { nodeModel: `m.${id}`, properties: {}, inputs: { in: {} }, outputs: { out: {} } } });
const e = (source: string, target: string, selected = false) => ({ id: `${source}-${target}`, source, target, sourceHandle: 'out', targetHandle: 'in', selected });
const ok = () => ({ out: { status: 'SUCCESS', data: { location: 'opaque://x' } } });

describe('edge deletion decisions', () => {
    it('picks the selected edges only', () => {
        assert.deepEqual([...selectedEdgeIds([e('a', 'b', true), e('b', 'c')])], ['a-b']);
    });
    it('removes just those ids, keeping the rest', () => {
        assert.deepEqual(withoutEdgeIds([e('a', 'b'), e('b', 'c')], new Set(['a-b'])).map((x) => x.id), ['b-c']);
    });
    it('an edge-only selection counts as something to delete', () => {
        assert.equal(hasDeletableSelection([{ selected: false }], [e('a', 'b', true)]), true);
        assert.equal(hasDeletableSelection([{ selected: false }], [e('a', 'b')]), false);
        assert.equal(hasDeletableSelection([{ selected: true }], []), true);
    });
});

describe('removing an edge invalidates the target and everything after it', () => {
    const nodes = ['a', 'b', 'c', 'd'].map(n);
    const before = { nodes, edges: [e('a', 'b'), e('b', 'c'), e('a', 'd')] };
    const first = record(emptyCache, {
        graph: before, targetNodeId: 'c', runId: 'r1',
        nodeStatuses: { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS' },
        nodeToOutputsMap: { a: ok(), b: ok(), c: ok() },
    });
    const cache = record(first, {
        graph: before, targetNodeId: 'd', runId: 'r2',
        nodeStatuses: { a: 'SUCCESS', d: 'SUCCESS' },
        nodeToOutputsMap: { a: ok(), d: ok() },
    });

    it('the edge into b drops b and c, keeps unrelated d', () => {
        const after = { nodes, edges: [e('b', 'c'), e('a', 'd')] };
        assert.notEqual(nodeFingerprints(after).get('b'), nodeFingerprints(before).get('b'));
        const kept = Object.keys(select(cache, after, 'c'));
        assert.equal(kept.includes('b'), false);
        assert.equal(kept.includes('c'), false);
        // d is untouched by the removal, so it is still a valid feed for a node after it
        assert.deepEqual(Object.keys(select(cache, { nodes: [...nodes, n('e')], edges: [...after.edges, e('d', 'e')] }, 'e')).sort(), ['a', 'd']);
    });

    it('what remains satisfies the closure rule', () => {
        const after = { nodes, edges: [e('b', 'c'), e('a', 'd')] };
        const reusable = new Set(Object.keys(select(cache, after, 'c')));
        assert.deepEqual(resultlessAncestorViolations(after, (id) => reusable.has(id)), []);
    });
});
