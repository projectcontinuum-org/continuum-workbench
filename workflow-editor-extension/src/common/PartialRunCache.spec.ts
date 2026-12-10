import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyCache, evict, hasReusableOutputs, record, select, type NodeToOutputsMap, type PartialRunCache } from './PartialRunCache';
import type { FingerprintGraph } from './NodeFingerprint';

const n = (id: string, extra: Record<string, unknown> = {}) => ({
    id, type: 'BaseNode', position: { x: 0, y: 0 }, data: { nodeModel: `m.${id}`, properties: { v: 1 }, outputs: { out: {} } }, ...extra,
});
const loop = (id: string, extra: Record<string, unknown> = {}) => ({ ...n(id, extra), type: 'Loop' });
const e = (source: string, target: string, sourceHandle = 'out') => ({ source, target, sourceHandle, targetHandle: 'in' });
const ok = (extra: Record<string, unknown> = {}) => ({ status: 'SUCCESS', contentType: 'x', data: { location: 'opaque://' + Math.random() }, ...extra });
const out = (port = 'out') => ({ [port]: ok() });

/** a -> b -> c -> d, unrelated x */
type MutableGraph = { nodes: any[]; edges: any[] };
const chain = (): MutableGraph => ({
    nodes: [n('a'), n('b'), n('c'), n('d'), n('x')],
    edges: [e('a', 'b'), e('b', 'c'), e('c', 'd')],
});

function run(cache: PartialRunCache, graph: FingerprintGraph, target: string, statuses: Record<string, string>, outputs: NodeToOutputsMap) {
    return record(cache, { graph, targetNodeId: target, nodeStatuses: statuses, nodeToOutputsMap: outputs });
}

describe('select', () => {
    it('sends nothing for a source node and succeeds with an empty map', () => {
        assert.deepEqual(select(emptyCache, chain(), 'a'), {});
    });

    it('sends an empty map, not a refusal, when no ancestor has a result', () => {
        assert.deepEqual(select(emptyCache, chain(), 'd'), {});
        const diamond: FingerprintGraph = {
            nodes: [n('a'), n('b'), n('c'), n('d')],
            edges: [e('a', 'b'), e('a', 'c'), e('b', 'd'), e('c', 'd')],
        };
        assert.deepEqual(select(emptyCache, diamond, 'd'), {});
    });

    it('sends the part of the ancestors that is cached and leaves the rest to the platform', () => {
        const diamond: FingerprintGraph = {
            nodes: [n('a'), n('b'), n('c'), n('d')],
            edges: [e('a', 'b'), e('a', 'c'), e('b', 'd'), e('c', 'd')],
        };
        const outputs = out();
        const partial = record(emptyCache, { graph: diamond, targetNodeId: 'a', nodeStatuses: { a: 'SUCCESS' }, nodeToOutputsMap: { a: outputs } });
        assert.deepEqual(Object.keys(select(partial, diamond, 'd')), ['a']);
    });

    it('reuses a result after Play B, sends only ancestors of the target and never the target or below', () => {
        const graph = chain();
        const outputs = { a: out(), b: out() };
        let cache = run(emptyCache, graph, 'a', { a: 'SUCCESS' }, outputs);
        cache = run(cache, graph, 'b', { b: 'SUCCESS' }, outputs);
        const selection = select(cache, graph, 'c');
        assert.deepEqual(Object.keys(selection).sort(), ['a', 'b']);
        assert.equal(selection.b, outputs.b, 'kept verbatim by reference');
        assert.equal(Object.keys(select(cache, graph, 'b')).join(), 'a');
    });

    it('drops an edited node and its descendants from the map but keeps the entries', () => {
        const graph = chain();
        const cache = run(run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: out() }), graph, 'b', { b: 'SUCCESS' }, { b: out() });
        const edited = chain();
        edited.nodes[0] = n('a', { data: { nodeModel: 'm.a', properties: { v: 2 }, outputs: { out: {} } } });
        assert.deepEqual(select(cache, edited, 'c'), {});
        assert.equal(cache.entries.size, 2);
        assert.deepEqual(Object.keys(select(cache, chain(), 'c')).sort(), ['a', 'b']);
    });

    it('keeps the cache valid across a position-only change', () => {
        const graph = chain();
        const cache = run(run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: out() }), graph, 'b', { b: 'SUCCESS' }, { b: out() });
        const moved = chain();
        moved.nodes[1] = { ...moved.nodes[1], position: { x: 50, y: 50 }, selected: true };
        assert.deepEqual(Object.keys(select(cache, moved, 'c')).sort(), ['a', 'b']);
    });

    it('leaves out a node whose required source port is absent or failed, so it runs again', () => {
        const graph = chain();
        const cache = run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: { other: ok() } });
        assert.equal(cache.entries.size, 1);
        assert.deepEqual(select(cache, graph, 'b'), {});
    });
});

describe('record', () => {
    it('never records a failed, cancelled, not-requested or skipped target', () => {
        const graph = chain();
        for (const status of ['FAILED', 'CANCELLED', 'NOT_REQUESTED', 'SKIPPED']) {
            const cache = run(emptyCache, graph, 'b', { a: 'SUCCESS', b: status, c: 'NOT_REQUESTED' }, { a: out(), b: out() });
            assert.deepEqual([...cache.entries.keys()], ['a'], status);
        }
    });

    it('also records the ancestors the run executed (or reused) when they succeeded', () => {
        const cache = run(emptyCache, chain(), 'c', { a: 'SUCCESS', b: 'WARNING', c: 'SUCCESS' }, { a: out(), b: out(), c: out() });
        assert.deepEqual([...cache.entries.keys()].sort(), ['a', 'b', 'c']);
    });

    it('does not record an ancestor that failed or was not requested, nor anything that depends on it', () => {
        const cache = run(emptyCache, chain(), 'c', { a: 'SUCCESS', b: 'NOT_REQUESTED', c: 'SUCCESS' }, { a: out(), c: out() });
        assert.deepEqual([...cache.entries.keys()], ['a']);
    });

    it('does not record members of an ancestor loop that did not complete', () => {
        const graph: FingerprintGraph = { nodes: [loop('L'), n('m', { parentId: 'L' }), n('t')], edges: [e('m', 't')] };
        const cache = run(emptyCache, graph, 't', { L: 'FAILED', m: 'SUCCESS', t: 'FAILED' }, { m: out() });
        assert.equal(cache.entries.size, 0);
    });

    it('records a WARNING node with a usable port and rejects ones without', () => {
        const graph = chain();
        assert.equal(run(emptyCache, graph, 'a', { a: 'WARNING' }, { a: out() }).entries.has('a'), true);
        const warned = run(emptyCache, graph, 'a', { a: 'WARNING' }, { a: out() });
        assert.deepEqual(Object.keys(select(warned, graph, 'b')), ['a']);
        assert.equal(run(emptyCache, graph, 'a', { a: 'WARNING' }, {}).entries.size, 0);
        assert.equal(run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: { out: ok({ status: 'FAILED' }) } }).entries.size, 0);
        assert.equal(run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: { $error: ok() } }).entries.size, 0);
        assert.equal(run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: { $error: ok(), out: ok({ status: 'WARNING' }) } }).entries.size, 1);
    });

    it('re-running a node replaces its entry and drops those of its descendants', () => {
        const graph = chain();
        let cache = run(emptyCache, graph, 'c', { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS' }, { a: out(), b: out(), c: out() });
        assert.deepEqual([...cache.entries.keys()].sort(), ['a', 'b', 'c']);
        const newOutputs = out();
        cache = run(cache, graph, 'b', { a: 'SUCCESS', b: 'SUCCESS' }, { a: out(), b: newOutputs });
        assert.deepEqual([...cache.entries.keys()].sort(), ['a', 'b']);
        assert.equal(cache.entries.get('b')?.outputs, newOutputs);
    });

    it('a failed re-run deletes the node entry and its descendants', () => {
        const graph = chain();
        let cache = run(emptyCache, graph, 'c', { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS' }, { a: out(), b: out(), c: out() });
        cache = run(cache, graph, 'b', { a: 'SUCCESS', b: 'FAILED' }, { a: out() });
        assert.deepEqual([...cache.entries.keys()], ['a']);
    });

    it('leaves unrelated entries untouched', () => {
        const graph = chain();
        let cache = run(emptyCache, graph, 'x', { x: 'SUCCESS' }, { x: out() });
        cache = run(cache, graph, 'b', { a: 'SUCCESS', b: 'SUCCESS' }, { a: out(), b: out() });
        assert.deepEqual([...cache.entries.keys()].sort(), ['a', 'b', 'x']);
    });

    it('does not mutate the previous cache', () => {
        const before = run(emptyCache, chain(), 'a', { a: 'SUCCESS' }, { a: out() });
        run(before, chain(), 'a', { a: 'FAILED' }, {});
        assert.equal(before.entries.size, 1);
    });
});

describe('evict', () => {
    it('removes only the given entries, and Play afterwards leaves them out of the map', () => {
        const graph = chain();
        let cache = run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: out() });
        cache = run(cache, graph, 'x', { x: 'SUCCESS' }, { x: out() });
        const evicted = evict(cache, ['a']);
        assert.deepEqual([...evicted.entries.keys()], ['x']);
        assert.deepEqual(select(evicted, graph, 'b'), {});
        assert.equal(cache.entries.size, 2);
    });
});

describe('select cascade', () => {
    const longChain = (): MutableGraph => ({
        nodes: [n('a'), n('b'), n('c'), n('d'), n('e')],
        edges: [e('a', 'b'), e('b', 'c'), e('c', 'd'), e('d', 'e')],
    });
    const ran = (graph: FingerprintGraph, target: string, ids: string[]) =>
        run(emptyCache, graph, target, Object.fromEntries(ids.map((id) => [id, 'SUCCESS'])), Object.fromEntries(ids.map((id) => [id, out()])));

    it('a missing mid-chain ancestor also drops everything cached after it (b gone: c and d go too, a stays)', () => {
        const graph = longChain();
        const cache = evict(ran(graph, 'd', ['a', 'b', 'c', 'd']), ['b']);
        assert.deepEqual(Object.keys(select(cache, graph, 'e')), ['a']);
    });

    it('cascades through several hops when the first ancestor is gone (a gone: b, c, d all excluded)', () => {
        const graph = longChain();
        const cache = evict(ran(graph, 'd', ['a', 'b', 'c', 'd']), ['a']);
        assert.deepEqual(select(cache, graph, 'e'), {});
    });

    it('an edited mid-chain ancestor drops what depends on it and keeps what does not', () => {
        const graph = longChain();
        const cache = ran(graph, 'd', ['a', 'b', 'c', 'd']);
        const edited = longChain();
        edited.nodes[1] = n('b', { data: { nodeModel: 'm.b', properties: { v: 2 }, outputs: { out: {} } } });
        assert.deepEqual(Object.keys(select(cache, edited, 'e')), ['a']);
    });

    it('a branch that does not depend on the dropped node is kept (diamond: b gone drops d, keeps a and c)', () => {
        const graph: FingerprintGraph = {
            nodes: [n('a'), n('b'), n('c'), n('d'), n('t')],
            edges: [e('a', 'b'), e('a', 'c'), e('b', 'd'), e('c', 'd'), e('d', 't')],
        };
        const cache = evict(ran(graph, 'd', ['a', 'b', 'c', 'd']), ['b']);
        assert.deepEqual(Object.keys(select(cache, graph, 't')).sort(), ['a', 'c']);
    });

    it('a node is dropped when the port it must supply failed, and so is everything depending on it', () => {
        const graph = longChain();
        const cache = ran(graph, 'd', ['a', 'b', 'c', 'd']);
        const failed = { entries: new Map(cache.entries).set('b', { ...cache.entries.get('b')!, outputs: { out: ok({ status: 'FAILED' }) } }) };
        assert.deepEqual(Object.keys(select(failed, graph, 'e')), ['a']);
    });

    it('never sends a node whose own ancestor is missing from the map', () => {
        const graph = longChain();
        const base = ran(graph, 'd', ['a', 'b', 'c', 'd']);
        for (const gone of ['a', 'b', 'c']) {
            const map = select(evict(base, [gone]), graph, 'e');
            const sentIds = new Set(Object.keys(map));
            const upstream: Record<string, string[]> = { b: ['a'], c: ['b'], d: ['c'] };
            for (const id of sentIds) {
                assert.ok((upstream[id] ?? []).every((parent) => sentIds.has(parent)), `${id} sent without its ancestor when ${gone} is gone`);
            }
        }
    });
});

describe('loops', () => {
    /** a -> L{m1 -> m2} -> t ; p -> m2 (outside feed) */
    const loopGraph = (): FingerprintGraph => ({
        nodes: [n('a'), n('p'), loop('L'), n('m1', { parentId: 'L' }), n('m2', { parentId: 'L' }), n('t')],
        edges: [e('a', 'm1'), e('m1', 'm2'), e('p', 'm2'), e('m2', 't')],
    });

    it('a loop member target sends the cached external ancestors and none of the loop', () => {
        const graph = loopGraph();
        const cache = run(run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: out() }), graph, 'p', { p: 'SUCCESS' }, { p: out() });
        assert.deepEqual(Object.keys(select(cache, graph, 'm2')).sort(), ['a', 'p']);
        assert.deepEqual(select(emptyCache, graph, 'm1'), {});
    });

    it('a missing external ancestor of the loop is simply not sent', () => {
        const graph = loopGraph();
        const cache = run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: out() });
        assert.deepEqual(Object.keys(select(cache, graph, 'm1')), ['a']);
    });

    const cachedLoop = () => {
        const graph = loopGraph();
        let cache = run(emptyCache, graph, 'a', { a: 'SUCCESS' }, { a: out() });
        cache = run(cache, graph, 'p', { p: 'SUCCESS' }, { p: out() });
        cache = run(cache, graph, 'L', { L: 'SUCCESS', m1: 'SUCCESS', m2: 'SUCCESS' }, { m2: out(), m1: out(), L: out() });
        return { graph, cache };
    };

    it('a fully cached loop in front of the target is sent whole (members and its own entry) and reused', () => {
        const { graph, cache } = cachedLoop();
        assert.deepEqual(Object.keys(select(cache, graph, 't')).sort(), ['L', 'a', 'm1', 'm2', 'p']);
    });

    it('the loop node own entry is optional: the members alone make it reusable', () => {
        const { graph, cache } = cachedLoop();
        const noLoopEntry: PartialRunCache = { entries: new Map([...cache.entries].filter(([id]) => id !== 'L')) };
        assert.deepEqual(Object.keys(select(noLoopEntry, graph, 't')).sort(), ['a', 'm1', 'm2', 'p']);
    });

    it('a loop with a member that has no valid result is not sent at all, and neither is what it feeds', () => {
        const { graph, cache } = cachedLoop();
        const holed: PartialRunCache = { entries: new Map([...cache.entries].filter(([id]) => id !== 'm1')) };
        assert.deepEqual(Object.keys(select(holed, graph, 't')).sort(), ['a', 'p']);
    });

    it('an edited member makes the loop run again', () => {
        const { graph, cache } = cachedLoop();
        const edited = { nodes: graph.nodes.map((node) => (node.id === 'm2' ? n('m2', { parentId: 'L', data: { nodeModel: 'm.m2', properties: { v: 2 }, outputs: { out: {} } } }) : node)), edges: graph.edges };
        assert.deepEqual(Object.keys(select(cache, edited, 't')).sort(), ['a', 'p']);
    });

    it('a loop whose provider has to run again runs again too, and sends none of its members', () => {
        const { graph, cache } = cachedLoop();
        const noProvider: PartialRunCache = { entries: new Map([...cache.entries].filter(([id]) => id !== 'a')) };
        assert.deepEqual(Object.keys(select(noProvider, graph, 't')).sort(), ['p']);
    });

    it('a node below a reused loop stays sent; below a loop that runs again it is dropped, transitively', () => {
        /** a -> L{m1} -> q -> r -> t, and a side input s -> r */
        const graph: FingerprintGraph = {
            nodes: [n('a'), n('s'), loop('L'), n('m1', { parentId: 'L' }), n('q'), n('r'), n('t')],
            edges: [e('a', 'm1'), e('m1', 'q'), e('q', 'r'), e('s', 'r'), e('r', 't')],
        };
        const all: Record<string, string> = { a: 'SUCCESS', s: 'SUCCESS', L: 'SUCCESS', m1: 'SUCCESS', q: 'SUCCESS', r: 'SUCCESS' };
        const cache = run(emptyCache, graph, 'r', all, Object.fromEntries(Object.keys(all).map((id) => [id, out()])));
        assert.deepEqual(Object.keys(select(cache, graph, 't')).sort(), ['L', 'a', 'm1', 'q', 'r', 's']);
        const holed: PartialRunCache = { entries: new Map([...cache.entries].filter(([id]) => id !== 'm1')) };
        assert.deepEqual(Object.keys(select(holed, graph, 't')).sort(), ['a', 's']);
    });

    it('records nothing of a loop that failed, even for members that succeeded earlier', () => {
        const graph = loopGraph();
        const cache = run(emptyCache, graph, 'L', { L: 'FAILED', m1: 'SUCCESS', m2: 'FAILED' }, { m1: out(), m2: out(), L: out() });
        assert.equal(cache.entries.size, 0);
    });

    it('records the members of a loop that completed with a warning', () => {
        const graph = loopGraph();
        const cache = run(emptyCache, graph, 'L', { a: 'SUCCESS', p: 'SUCCESS', L: 'WARNING', m1: 'SUCCESS' }, { a: out(), p: out(), m1: out(), L: out() });
        assert.ok(cache.entries.has('m1'));
    });
});

describe('hasReusableOutputs', () => {
    it('is false for undefined and empty', () => {
        assert.equal(hasReusableOutputs(undefined), false);
        assert.equal(hasReusableOutputs({}), false);
    });
});

describe('record: a re-run invalidates what is below it', () => {
    /** a -> b -> t, a -> side */
    const graph: FingerprintGraph = {
        nodes: [n('a'), n('b'), n('side'), n('t')],
        edges: [e('a', 'b'), e('b', 't'), e('a', 'side')],
    };
    const all = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, 'SUCCESS']));
    const outs = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, out()]));

    it('drops a cached side branch below a unit that executed again', () => {
        const before = run(emptyCache, graph, 'side', all(['a', 'side']), outs(['a', 'side']));
        const after = record(before, {
            graph, targetNodeId: 't', nodeStatuses: all(['a', 'b', 't']), nodeToOutputsMap: outs(['a', 'b', 't']),
        });
        assert.deepEqual([...after.entries.keys()].sort(), ['a', 'b', 't']);
    });

    it('keeps the side branch when the unit above it was only reused', () => {
        const before = run(emptyCache, graph, 'side', all(['a', 'side']), outs(['a', 'side']));
        const after = record(before, {
            graph, targetNodeId: 't', nodeStatuses: all(['a', 'b', 't']), nodeToOutputsMap: outs(['a', 'b', 't']),
            reusedNodeIds: new Set(['a']),
        });
        assert.deepEqual([...after.entries.keys()].sort(), ['a', 'b', 'side', 't']);
    });
});

describe('record: a loop with a reused member counts as reused', () => {
    /** a -> L{m1} -> t ; L -> side */
    const graph: FingerprintGraph = {
        nodes: [n('a'), loop('L'), n('m1', { parentId: 'L' }), n('side'), n('t')],
        edges: [e('a', 'm1'), e('m1', 't'), e('m1', 'side')],
    };
    const ids = ['a', 'L', 'm1', 't'];
    const statuses = Object.fromEntries(ids.map((id) => [id, 'SUCCESS']));
    const outputs = Object.fromEntries(ids.map((id) => [id, out()]));
    const before = run(emptyCache, graph, 'side', { ...statuses, side: 'SUCCESS' }, { ...outputs, side: out() });

    it('keeps what is below the loop when one of its members was sent', () => {
        const after = record(before, { graph, targetNodeId: 't', nodeStatuses: statuses, nodeToOutputsMap: outputs, reusedNodeIds: new Set(['a', 'm1']) });
        assert.ok(after.entries.has('side'));
    });

    it('drops what is below the loop when none of its members was sent', () => {
        const after = record(before, { graph, targetNodeId: 't', nodeStatuses: statuses, nodeToOutputsMap: outputs, reusedNodeIds: new Set(['a']) });
        assert.equal(after.entries.has('side'), false);
    });
});

describe('record keeps the stage progress of a result', () => {
    const graph = chain();
    const progress = { stageStatus: { load: 'COMPLETED', score: 'COMPLETED' }, totalDurationMs: 1200 };

    it('stores the progress the node reported, and keeps it when a later run only reused the node', () => {
        const first = record(emptyCache, {
            graph, targetNodeId: 'b', nodeStatuses: { a: 'SUCCESS', b: 'SUCCESS' }, nodeToOutputsMap: { a: out(), b: out() }, nodeRunData: { a: { nodeProgress: progress } },
        });
        assert.deepEqual(first.entries.get('a')?.runData, { nodeProgress: progress });
        const second = record(first, {
            graph, targetNodeId: 'c', nodeStatuses: { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS' }, nodeToOutputsMap: { a: out(), b: out(), c: out() },
            reusedNodeIds: new Set(['a', 'b']),
        });
        assert.deepEqual(second.entries.get('a')?.runData, { nodeProgress: progress });
    });

    it('does not carry the progress over to a node that was edited and ran again', () => {
        const first = record(emptyCache, { graph, targetNodeId: 'a', nodeStatuses: { a: 'SUCCESS' }, nodeToOutputsMap: { a: out() }, nodeRunData: { a: { nodeProgress: progress } } });
        const edited = { nodes: graph.nodes.map((node) => (node.id === 'a' ? n('a', { data: { nodeModel: 'm.a', properties: { v: 2 }, outputs: { out: {} } } }) : node)), edges: graph.edges };
        const second = record(first, { graph: edited, targetNodeId: 'a', nodeStatuses: { a: 'SUCCESS' }, nodeToOutputsMap: { a: out() } });
        assert.equal(second.entries.get('a')?.runData, undefined);
    });
});
