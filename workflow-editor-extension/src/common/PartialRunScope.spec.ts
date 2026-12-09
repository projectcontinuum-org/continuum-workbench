import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    ancestorNodes,
    downstreamNodes,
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
