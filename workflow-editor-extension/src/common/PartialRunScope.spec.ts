import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    ancestorNodes,
    downstreamNodes,
    executionImpact,
    orderedAncestorUnits,
    requiredFeeds,
    resetScope,
    targetUnit,
    unitMembers,
} from './PartialRunScope';
import type { GraphLike } from './LoopTopology';

const n = (id: string, extra: Record<string, unknown> = {}) => ({ id, type: 'BaseNode', ...extra });
const loop = (id: string, extra: Record<string, unknown> = {}) => ({ id, type: 'Loop', ...extra });
const e = (source: string, target: string, sourceHandle = 'out') => ({ source, target, sourceHandle, targetHandle: 'in' });
const sorted = (set: ReadonlySet<string>) => [...set].sort();

/** a -> b -> d, a -> c -> d (diamond), x unrelated, d -> z */
const diamond: GraphLike = {
    nodes: [n('a'), n('b'), n('c'), n('d'), n('x'), n('z')],
    edges: [e('a', 'b'), e('a', 'c'), e('b', 'd'), e('c', 'd'), e('d', 'z')],
};

/** a -> L{m1 -> m2 -> inner{k}} -> t ; a -> m1, p -> m2 (p outside), m2 -> t */
const loops: GraphLike = {
    nodes: [
        n('a'), n('p'), loop('L'), n('m1', { parentId: 'L' }), n('m2', { parentId: 'L' }),
        loop('inner', { parentId: 'L' }), n('k', { parentId: 'inner' }), n('t'),
    ],
    edges: [e('a', 'm1'), e('m1', 'm2'), e('p', 'm2'), e('m2', 'k'), e('m2', 't', 'res')],
};

describe('targetUnit / unitMembers', () => {
    it('is the node itself for a plain node and the outermost loop for members at any depth', () => {
        assert.equal(targetUnit('d', diamond), 'd');
        assert.equal(targetUnit('m1', loops), 'L');
        assert.equal(targetUnit('k', loops), 'L');
        assert.equal(targetUnit('inner', loops), 'L');
        assert.equal(targetUnit('L', loops), 'L');
    });

    it('expands a loop to all nested members', () => {
        assert.deepEqual(sorted(unitMembers('L', loops)), ['L', 'inner', 'k', 'm1', 'm2']);
        assert.deepEqual(sorted(unitMembers('d', diamond)), ['d']);
    });
});

describe('ancestorNodes', () => {
    it('collects the transitive ancestors of a diamond and excludes unrelated and downstream nodes', () => {
        assert.deepEqual(sorted(ancestorNodes('d', diamond)), ['a', 'b', 'c']);
    });

    it('is empty for a source node', () => {
        assert.deepEqual(sorted(ancestorNodes('a', diamond)), []);
    });

    it('ignores edges inside the loop and expands a loop ancestor to all its members', () => {
        assert.deepEqual(sorted(ancestorNodes('L', loops)), ['a', 'p']);
        assert.deepEqual(sorted(ancestorNodes('t', loops)), ['L', 'a', 'inner', 'k', 'm1', 'm2', 'p']);
    });

    it('is empty when the only ancestors are inside the target loop', () => {
        const graph: GraphLike = { nodes: [loop('L'), n('m1', { parentId: 'L' }), n('m2', { parentId: 'L' })], edges: [e('m1', 'm2')] };
        assert.deepEqual(sorted(ancestorNodes('m2', graph)), []);
    });
});

describe('downstreamNodes and resetScope', () => {
    it('downstream excludes the unit itself', () => {
        assert.deepEqual(sorted(downstreamNodes('b', diamond)), ['d', 'z']);
    });

    it('resets a plain node with its descendants, a sink alone and a diamond branch correctly', () => {
        assert.deepEqual(sorted(resetScope('b', diamond)), ['b', 'd', 'z']);
        assert.deepEqual(sorted(resetScope('z', diamond)), ['z']);
        assert.deepEqual(sorted(resetScope('a', diamond)), ['a', 'b', 'c', 'd', 'z']);
    });

    it('resetting a loop member or the loop resets the whole loop and everything after it', () => {
        const expected = ['L', 'inner', 'k', 'm1', 'm2', 't'];
        assert.deepEqual(sorted(resetScope('m1', loops)), expected);
        assert.deepEqual(sorted(resetScope('k', loops)), expected);
        assert.deepEqual(sorted(resetScope('L', loops)), expected);
    });
});

describe('requiredFeeds', () => {
    it('lists every edge entering the unit from outside once per source port', () => {
        assert.deepEqual(requiredFeeds('d', diamond), [
            { sourceNodeId: 'b', sourcePortId: 'out' },
            { sourceNodeId: 'c', sourcePortId: 'out' },
        ]);
        assert.deepEqual(requiredFeeds('L', loops), [
            { sourceNodeId: 'a', sourcePortId: 'out' },
            { sourceNodeId: 'p', sourcePortId: 'out' },
        ]);
        assert.deepEqual(requiredFeeds('a', diamond), []);
    });

    it('keeps different ports of one source apart', () => {
        const graph: GraphLike = { nodes: [n('s'), n('t')], edges: [e('s', 't', 'one'), e('s', 't', 'two'), e('s', 't', 'one')] };
        assert.deepEqual(requiredFeeds('t', graph).map((feed) => feed.sourcePortId), ['one', 'two']);
    });
});

describe('orderedAncestorUnits', () => {
    it('puts sources first with ties broken by id', () => {
        assert.deepEqual(orderedAncestorUnits('d', diamond), ['a', 'b', 'c']);
        assert.deepEqual(orderedAncestorUnits('t', loops), ['a', 'p', 'L']);
    });

    it('terminates on a cyclic graph', () => {
        const cyclic: GraphLike = { nodes: [n('a'), n('b'), n('c')], edges: [e('a', 'b'), e('b', 'a'), e('b', 'c')] };
        assert.equal(orderedAncestorUnits('c', cyclic).length, 2);
    });
});

describe('executionImpact', () => {
    const impact = (target: string, reused: string[], graph: GraphLike) => {
        const { executing, downstream } = executionImpact(target, new Set(reused), graph);
        return { executing: sorted(executing), downstream: sorted(downstream) };
    };

    it('executes the target and every ancestor that has no reused result, and the nodes below them are affected', () => {
        assert.deepEqual(impact('d', [], diamond), { executing: ['a', 'b', 'c', 'd'], downstream: ['b', 'c', 'd', 'z'] });
        assert.deepEqual(impact('d', ['a'], diamond), { executing: ['b', 'c', 'd'], downstream: ['d', 'z'] });
        assert.deepEqual(impact('d', ['a', 'b', 'c'], diamond), { executing: ['d'], downstream: ['z'] });
    });

    it('never touches nodes that are neither ancestors nor below an executing node', () => {
        // a runs again, so everything below it is affected (c included, though it is not an ancestor of b); x is unrelated.
        assert.deepEqual(impact('b', [], diamond), { executing: ['a', 'b'], downstream: ['b', 'c', 'd', 'z'] });
        assert.deepEqual(impact('b', ['a'], diamond), { executing: ['b'], downstream: ['d', 'z'] });
    });

    it('a source target executes alone', () => {
        assert.deepEqual(impact('a', [], diamond).executing, ['a']);
    });

    it('a loop member as target runs the whole loop, nested members included, and what the loop feeds is affected', () => {
        const wholeLoop = ['L', 'inner', 'k', 'm1', 'm2'];
        for (const target of ['m1', 'm2', 'k', 'inner', 'L']) {
            assert.deepEqual(impact(target, ['a', 'p'], loops), { executing: wholeLoop, downstream: ['t'] }, target);
        }
    });

    it('a loop in front of the target that is not reused executes all its members together with the providers that are not reused', () => {
        assert.deepEqual(impact('t', [], loops).executing, ['L', 'a', 'inner', 'k', 'm1', 'm2', 'p', 't']);
        assert.deepEqual(impact('t', ['a', 'p'], loops).executing, ['L', 'inner', 'k', 'm1', 'm2', 't']);
    });

    it('a loop in front of the target whose members are all reused executes nothing of it', () => {
        assert.deepEqual(impact('t', ['a', 'p', 'L', 'm1', 'm2', 'inner', 'k'], loops), { executing: ['t'], downstream: [] });
    });

    it('a loop counts as reused as soon as one of its nodes is sent as reused, because a loop is only ever sent whole', () => {
        assert.deepEqual(impact('t', ['a', 'p', 'm1'], loops).executing, ['t']);
    });
});
