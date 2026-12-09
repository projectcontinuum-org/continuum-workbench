import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { idleRunState, reduceRunState, type EditorRunEvent, type EditorRunState } from './EditorRunState';
import { emptyCache, evict, record, select, type NodeToOutputsMap, type PartialRunCache } from './PartialRunCache';
import { resetScope } from './PartialRunScope';
import { nodeRunStatus } from './NodePlayPresentation';
import { cacheHasResult, overlayHasResult, resultlessAncestorViolations } from './RunResultInvariant';
import { mergeRunDisplay } from './MergedRunDisplay';
import type { FingerprintGraph } from './NodeFingerprint';

const n = (id: string, extra: Record<string, unknown> = {}) => ({
    id, type: 'BaseNode', position: { x: 0, y: 0 }, data: { nodeModel: `m.${id}`, properties: { v: 1 }, outputs: { out: {} } }, ...extra,
});
const loop = (id: string) => ({ ...n(id), type: 'Loop' });
const e = (source: string, target: string) => ({ source, target, sourceHandle: 'out', targetHandle: 'in' });
const out = () => ({ out: { status: 'SUCCESS', data: { location: 'opaque://x' } } });

const chain: FingerprintGraph = { nodes: [n('a'), n('b'), n('c'), n('d')], edges: [e('a', 'b'), e('b', 'c'), e('c', 'd')] };
const diamond: FingerprintGraph = {
    nodes: [n('a'), n('b'), n('c'), n('d'), n('z')],
    edges: [e('a', 'b'), e('a', 'c'), e('b', 'd'), e('c', 'd'), e('d', 'z')],
};
const loopGraph: FingerprintGraph = {
    nodes: [n('a'), n('p'), loop('L'), n('m1', { parentId: 'L' }), n('m2', { parentId: 'L' }), n('t')],
    edges: [e('a', 'm1'), e('m1', 'm2'), e('p', 'm2'), e('m2', 't')],
};

interface World { cache: PartialRunCache; state: EditorRunState }

/** What the editor holds after a finished run: the cache and the overlay state, built the way the editor builds them. */
function finished(graph: FingerprintGraph, target: string, statuses: Record<string, string>, previous: PartialRunCache = emptyCache): World {
    const outputs: NodeToOutputsMap = Object.fromEntries(Object.entries(statuses).filter(([, s]) => s === 'SUCCESS' || s === 'WARNING').map(([id]) => [id, out()]));
    const events: EditorRunEvent[] = [
        { type: 'start-requested', targetNodeId: target, graphFingerprint: 'g' },
        { type: 'started', runId: 'r' },
        { type: 'update', update: {
            executionUUID: 'r', status: 'FINISHED',
            workflow: { nodes: graph.nodes.map((node) => ({ id: node.id, data: { status: statuses[node.id] ?? 'NOT_REQUESTED' } })), edges: [] },
            nodeToOutputsMap: outputs,
        } },
    ];
    return {
        cache: record(previous, { graph, targetNodeId: target, nodeStatuses: statuses, nodeToOutputsMap: outputs, runId: 'r' }),
        state: events.reduce(reduceRunState, idleRunState),
    };
}

function reset(world: World, graph: FingerprintGraph, nodeId: string): World {
    const scope = [...resetScope(nodeId, graph)];
    return { cache: evict(world.cache, scope), state: reduceRunState(world.state, { type: 'reset', nodeIds: scope }) };
}

function violations(world: World, graph: FingerprintGraph) {
    return {
        overlay: resultlessAncestorViolations(graph, overlayHasResult(world.state)),
        cache: resultlessAncestorViolations(graph, cacheHasResult(world.cache, graph)),
    };
}

const allSuccess = (graph: FingerprintGraph) => Object.fromEntries(graph.nodes.map((node) => [node.id, 'SUCCESS']));
const NONE = { overlay: [], cache: [] };

describe('the invariant helper', () => {
    it('reports a result standing on a node without one', () => {
        assert.deepEqual(resultlessAncestorViolations(chain, (id) => id === 'c'), ['c <- a', 'c <- b']);
        assert.deepEqual(resultlessAncestorViolations(chain, (id) => id !== 'b'), ['c <- b', 'd <- b']);
        assert.deepEqual(resultlessAncestorViolations(chain, () => true), []);
        assert.deepEqual(resultlessAncestorViolations(chain, () => false), []);
    });
});

describe('Reset keeps overlay and cache consistent', () => {
    it('a finished run is consistent', () => {
        assert.deepEqual(violations(finished(chain, 'd', allSuccess(chain)), chain), NONE);
    });

    it('chain: resetting b clears b, c, d from the overlay and the cache and keeps a', () => {
        const after = reset(finished(chain, 'd', allSuccess(chain)), chain, 'b');
        assert.deepEqual(violations(after, chain), NONE);
        assert.deepEqual([...after.cache.entries.keys()], ['a']);
        const has = overlayHasResult(after.state);
        assert.deepEqual(chain.nodes.map((node) => has(node.id)), [true, false, false, false]);
    });

    it('diamond: resetting one branch clears its join and everything after, the sibling branch and the source stay', () => {
        const after = reset(finished(diamond, 'z', allSuccess(diamond)), diamond, 'b');
        assert.deepEqual(violations(after, diamond), NONE);
        assert.deepEqual([...after.cache.entries.keys()].sort(), ['a', 'c']);
    });

    it('diamond: resetting the source clears every branch', () => {
        const after = reset(finished(diamond, 'z', allSuccess(diamond)), diamond, 'a');
        assert.deepEqual(violations(after, diamond), NONE);
        assert.equal(after.cache.entries.size, 0);
    });

    it('loop: resetting a member clears the whole loop and what follows it, not the loop inputs', () => {
        const world = finished(loopGraph, 't', allSuccess(loopGraph));
        const after = reset(world, loopGraph, 'm1');
        assert.deepEqual(violations(after, loopGraph), NONE);
        assert.deepEqual([...after.cache.entries.keys()].sort(), ['a', 'p']);
    });

    it('loop: resetting the loop clears members and what follows', () => {
        const after = reset(finished(loopGraph, 't', allSuccess(loopGraph)), loopGraph, 'L');
        assert.deepEqual(violations(after, loopGraph), NONE);
        assert.deepEqual([...after.cache.entries.keys()].sort(), ['a', 'p']);
    });

    it('re-running a node after its Reset keeps the state consistent', () => {
        const reseted = reset(finished(chain, 'd', allSuccess(chain)), chain, 'b');
        const rerun = finished(chain, 'c', { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS' }, reseted.cache);
        assert.deepEqual(violations(rerun, chain), NONE);
        assert.deepEqual([...rerun.cache.entries.keys()].sort(), ['a', 'b', 'c']);
    });
});

describe('other operations that change results keep the invariant', () => {
    it('a failed target removes its own and downstream entries and leaves consistent ones', () => {
        const world = finished(chain, 'b', { a: 'SUCCESS', b: 'SUCCESS' });
        const failed = finished(chain, 'c', { a: 'SUCCESS', b: 'SUCCESS', c: 'FAILED' }, world.cache);
        assert.deepEqual(violations(failed, chain), NONE);
        assert.deepEqual([...failed.cache.entries.keys()].sort(), ['a', 'b']);
    });

    it('a failed ancestor stores nothing after it', () => {
        const failed = finished(chain, 'd', { a: 'SUCCESS', b: 'FAILED', c: 'NOT_REQUESTED', d: 'NOT_REQUESTED' });
        assert.deepEqual(violations(failed, chain), NONE);
        assert.deepEqual([...failed.cache.entries.keys()], ['a']);
    });

    it('a cancelled run stores only what finished before it, in order', () => {
        const cancelled = finished(chain, 'd', { a: 'SUCCESS', b: 'CANCELLED', c: 'SUCCESS', d: 'NOT_REQUESTED' });
        assert.deepEqual(violations(cancelled, chain).cache, []);
        assert.deepEqual([...cancelled.cache.entries.keys()], ['a']);
    });

    it('a node that succeeded after an ancestor without a reusable result is not cached either', () => {
        const outputs: NodeToOutputsMap = { b: out(), a: { $error: { status: 'SUCCESS' } } };
        const cache = record(emptyCache, { graph: chain, targetNodeId: 'b', nodeStatuses: { a: 'SUCCESS', b: 'SUCCESS' }, nodeToOutputsMap: outputs });
        assert.equal(cache.entries.size, 0);
    });

    it('an incomplete ancestor loop leaves nothing cached after it', () => {
        const world = finished(loopGraph, 't', { a: 'SUCCESS', p: 'SUCCESS', L: 'FAILED', m1: 'SUCCESS', m2: 'FAILED', t: 'NOT_REQUESTED' });
        assert.deepEqual(violations(world, loopGraph).cache, []);
        assert.deepEqual([...world.cache.entries.keys()].sort(), ['a', 'p']);
    });

    it('after an edit, what is sent never contains a result without its ancestors', () => {
        const world = finished(chain, 'd', allSuccess(chain));
        const edited: FingerprintGraph = { nodes: chain.nodes.map((node) => (node.id === 'b' ? n('b', { data: { nodeModel: 'm.b', properties: { v: 2 }, outputs: { out: {} } } }) : node)), edges: chain.edges };
        const sent = select(world.cache, edited, 'd');
        assert.deepEqual(Object.keys(sent), ['a']);
        assert.deepEqual(resultlessAncestorViolations(edited, (id) => id in sent), []);
        // the stale entries stay in memory but are not trusted
        assert.deepEqual(resultlessAncestorViolations(edited, cacheHasResult(world.cache, edited)), []);
    });

    it('a dropped middle entry never leaves a trusted entry after it', () => {
        const world = finished(chain, 'd', allSuccess(chain));
        const holed: PartialRunCache = { entries: new Map([...world.cache.entries].filter(([id]) => id !== 'b')) };
        assert.deepEqual(resultlessAncestorViolations(chain, (id) => id in select(holed, chain, 'd')), []);
    });
});

describe('what is sent keeps the invariant when a drop cascades', () => {
    const sentIsConsistent = (graph: FingerprintGraph, cache: PartialRunCache, target: string) => {
        const sent = select(cache, graph, target);
        assert.deepEqual(resultlessAncestorViolations(graph, (id) => id in sent), []);
        return Object.keys(sent).sort();
    };

    it('diamond: an edited branch drops the join below it but keeps the sibling branch', () => {
        const world = finished(diamond, 'z', allSuccess(diamond));
        const edited: FingerprintGraph = {
            nodes: diamond.nodes.map((node) => (node.id === 'b' ? n('b', { data: { nodeModel: 'm.b', properties: { v: 2 }, outputs: { out: {} } } }) : node)),
            edges: diamond.edges,
        };
        assert.deepEqual(sentIsConsistent(edited, world.cache, 'z'), ['a', 'c']);
    });

    it('loop: a fully cached loop is sent whole; with one member missing nothing of it or below it is sent', () => {
        const world = finished(loopGraph, 't', allSuccess(loopGraph));
        assert.deepEqual(sentIsConsistent(loopGraph, world.cache, 't'), ['L', 'a', 'm1', 'm2', 'p']);
        const holed: PartialRunCache = { entries: new Map([...world.cache.entries].filter(([id]) => id !== 'm1')) };
        assert.deepEqual(sentIsConsistent(loopGraph, holed, 't'), ['a', 'p']);
    });

    it('loop: a side branch below a loop that runs again is dropped from the cache and the canvas', () => {
        const graph: FingerprintGraph = {
            nodes: [n('a'), loop('L'), n('m1'), n('t'), n('side')].map((node) => (node.id === 'm1' ? { ...node, parentId: 'L' } : node)),
            edges: [e('a', 'm1'), e('m1', 't'), e('m1', 'side')],
        };
        const first = finished(graph, 'side', allSuccess(graph));
        const rerun = finished(graph, 't', { a: 'SUCCESS', L: 'SUCCESS', m1: 'SUCCESS', t: 'SUCCESS', side: 'NOT_REQUESTED' }, first.cache);
        assert.deepEqual([...rerun.cache.entries.keys()].sort(), ['L', 'a', 'm1', 't']);
        assert.deepEqual(violations(rerun, graph), NONE);
    });
});

describe('the canvas merges the last run with the cache', () => {
    it('a node outside the last run keeps its result, Reset and outputs; the merged view is consistent', () => {
        const first = finished(chain, 'c', allSuccess({ nodes: chain.nodes.slice(0, 3), edges: [] }));
        // a later run of only `a` shows b and c as not requested, but they were also cleared from the cache by it:
        const outside = finished(diamond, 'b', { a: 'SUCCESS', b: 'SUCCESS', c: 'NOT_REQUESTED', d: 'NOT_REQUESTED', z: 'NOT_REQUESTED' });
        const withC = record(outside.cache, {
            graph: diamond, targetNodeId: 'c', nodeStatuses: { a: 'SUCCESS', c: 'SUCCESS' }, nodeToOutputsMap: { a: out(), c: out() }, reusedNodeIds: new Set(['a']),
        });
        const shown = mergeRunDisplay(outside.state, withC, diamond).state;
        assert.ok(first.cache.entries.size > 0);
        assert.equal(overlayHasResult(shown)('c'), true);
        assert.equal(overlayHasResult(shown)('d'), false);
        assert.deepEqual(resultlessAncestorViolations(diamond, overlayHasResult(shown)), []);
    });

    it('with no run at all the cached nodes are shown, and an edited one disappears with what is below it', () => {
        const world = finished(chain, 'c', { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS' });
        const shown = mergeRunDisplay(idleRunState, world.cache, chain);
        assert.deepEqual(chain.nodes.filter((node) => overlayHasResult(shown.state)(node.id)).map((node) => node.id), ['a', 'b', 'c']);
        const edited: FingerprintGraph = { nodes: chain.nodes.map((node) => (node.id === 'b' ? n('b', { data: { nodeModel: 'm.b', properties: { v: 9 }, outputs: { out: {} } } }) : node)), edges: chain.edges };
        const after = mergeRunDisplay(idleRunState, world.cache, edited).state;
        assert.deepEqual(edited.nodes.filter((node) => overlayHasResult(after)(node.id)).map((node) => node.id), ['a']);
    });

    it('the live status of a node in the latest run wins over its cache entry', () => {
        const world = finished(chain, 'c', allSuccess(chain));
        const live = finished(chain, 'b', { a: 'SUCCESS', b: 'FAILED', c: 'NOT_REQUESTED', d: 'NOT_REQUESTED' });
        const shown = mergeRunDisplay(live.state, world.cache, chain).state;
        assert.equal(nodeRunStatus('b', shown), 'FAILED');
    });
});

describe('the canvas while a Play is active', () => {
    const play = (graph: FingerprintGraph, target: string, reused: string[], live?: Record<string, string>) => {
        const events: EditorRunEvent[] = [{ type: 'start-requested', targetNodeId: target, graphFingerprint: 'g' }];
        if (live) {
            events.push({ type: 'started', runId: 'r2' }, { type: 'update', update: {
                executionUUID: 'r2', status: 'RUNNING',
                workflow: { nodes: graph.nodes.map((node) => ({ id: node.id, data: { status: live[node.id] ?? 'NOT_REQUESTED' } })), edges: [] },
            } });
        }
        return events;
    };
    const shownIds = (graph: FingerprintGraph, state: EditorRunState) =>
        graph.nodes.filter((node) => overlayHasResult(state)(node.id)).map((node) => node.id);

    it('chain: nothing at or below the target is shown while it runs; the reused part stays', () => {
        const world = finished(chain, 'd', allSuccess(chain));
        const sent = new Set(['a']);
        const startingState = play(chain, 'c', ['a']).reduce(reduceRunState, world.state);
        const shown = mergeRunDisplay(startingState, world.cache, chain, sent).state;
        assert.deepEqual(shownIds(chain, shown), ['a']);
        assert.deepEqual(resultlessAncestorViolations(chain, overlayHasResult(shown)), []);
    });

    it('chain: before the run has a snapshot there is nothing to flicker for what is reused', () => {
        const world = finished(chain, 'd', allSuccess(chain));
        const idleStart = play(chain, 'd', ['a', 'b', 'c']).reduce(reduceRunState, idleRunState);
        const shown = mergeRunDisplay(idleStart, world.cache, chain, new Set(['a', 'b', 'c'])).state;
        assert.deepEqual(shownIds(chain, shown), ['a', 'b', 'c']);
    });

    it('diamond: a re-executed branch hides the join below it; the other branch and the source stay', () => {
        const world = finished(diamond, 'z', allSuccess(diamond));
        // b is not sent (it runs again), a and c are reused
        const state = play(diamond, 'z', [], { a: 'SUCCESS', b: 'RUNNING', c: 'SUCCESS' }).reduce(reduceRunState, world.state);
        const shown = mergeRunDisplay(state, world.cache, diamond, new Set(['a', 'c'])).state;
        assert.deepEqual(shownIds(diamond, shown), ['a', 'c']);
        assert.deepEqual(resultlessAncestorViolations(diamond, overlayHasResult(shown)), []);
    });

    it('diamond: a side result below only a reused unit stays while the target runs', () => {
        const world = finished(diamond, 'z', allSuccess(diamond));
        const state = play(diamond, 'b', ['a']).reduce(reduceRunState, world.state);
        const shown = mergeRunDisplay(state, world.cache, diamond, new Set(['a'])).state;
        // c is below a (reused) and not below the executing target b: it keeps its result
        assert.deepEqual(shownIds(diamond, shown), ['a', 'c']);
    });

    it('loop in front of the target: the loop, its members and everything it feeds are hidden', () => {
        const world = finished(loopGraph, 't', allSuccess(loopGraph));
        const state = play(loopGraph, 't', ['a', 'p']).reduce(reduceRunState, world.state);
        const shown = mergeRunDisplay(state, world.cache, loopGraph, new Set(['a', 'p'])).state;
        assert.deepEqual(shownIds(loopGraph, shown), ['a', 'p']);
        assert.deepEqual(resultlessAncestorViolations(loopGraph, overlayHasResult(shown)), []);
    });

    it('loop in front of the target that is reused: it and its members stay shown, not executing', () => {
        const world = finished(loopGraph, 't', allSuccess(loopGraph));
        const sent = new Set(['a', 'p', 'L', 'm1', 'm2']);
        const state = play(loopGraph, 't', [...sent]).reduce(reduceRunState, world.state);
        const shown = mergeRunDisplay(state, world.cache, loopGraph, sent).state;
        assert.deepEqual(shownIds(loopGraph, shown).sort(), ['L', 'a', 'm1', 'm2', 'p']);
        assert.deepEqual(resultlessAncestorViolations(loopGraph, overlayHasResult(shown)), []);
    });

    it('a loop that is cancelled stores no member, and nothing after it', () => {
        const cancelled = finished(loopGraph, 't', { a: 'SUCCESS', p: 'SUCCESS', L: 'CANCELLED', m1: 'SUCCESS', m2: 'SUCCESS', t: 'NOT_REQUESTED' });
        assert.deepEqual([...cancelled.cache.entries.keys()].sort(), ['a', 'p']);
        assert.deepEqual(violations(cancelled, loopGraph).cache, []);
    });

    it('a merged node whose run id is unknown is not shown, so the viewer never gets an empty id', () => {
        const world = finished(chain, 'b', { a: 'SUCCESS', b: 'SUCCESS' });
        const noRunId: PartialRunCache = { entries: new Map([...world.cache.entries].map(([id, entry]) => [id, { ...entry, runId: undefined }])) };
        assert.deepEqual(shownIds(chain, mergeRunDisplay(idleRunState, noRunId, chain).state), []);
    });
});
