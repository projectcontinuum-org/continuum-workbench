import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decidePlay, decideRun, type PlayDecision } from './PlayDecision';
import { emptyCache, type PartialRunCache } from './PartialRunCache';
import { nodeFingerprints, type FingerprintGraph } from './NodeFingerprint';
import type { Preparation } from './RunPreparation';

const n = (id: string, nodeModel = `m.${id}`, extra: Record<string, unknown> = {}) => ({
    id, type: 'BaseNode', position: { x: 0, y: 0 }, data: { nodeModel, title: nodeModel, properties: { v: 1 }, outputs: { out: {} } }, ...extra,
});
const loop = (id: string) => n(id, 'm.Loop', { type: 'Loop' });
const e = (source: string, target: string, sourceHandle = 'out') => ({ source, target, sourceHandle, targetHandle: 'in' });
const ok = () => ({ status: 'SUCCESS', contentType: 'x', data: { location: 'opaque://result' } });

type TestNode = ReturnType<typeof n>;
type TestEdge = ReturnType<typeof e>;

/** A cache holding a valid result (fingerprint of the current graph, a usable `out` port) for exactly the given nodes. */
function cacheOf(graph: FingerprintGraph, nodeIds: string[], outputsOf: (id: string) => Record<string, unknown> = () => ({ out: ok() })): PartialRunCache {
    const fingerprints = nodeFingerprints(graph);
    return {
        entries: new Map(nodeIds.map((id) => [id, { fingerprint: fingerprints.get(id)!, status: 'SUCCESS', outputs: outputsOf(id) as never }])),
    };
}

const prepared = (graph: { nodes: TestNode[]; edges: TestEdge[] }, unregistered: string[]): Preparation<TestNode, TestEdge> => ({
    nodes: graph.nodes, edges: graph.edges, unregistered, definitionsChanged: false,
});

/** What the platform is sent as reused, or the message of the refusal. */
function outcome(decision: PlayDecision<TestNode, TestEdge>): string[] | string {
    return decision.kind === 'start' ? Object.keys(decision.nodeToOutputsMap).sort() : decision.message;
}

describe('a Play that has to execute an unregistered node', () => {
    /** s -> L{m1 -> m2} -> t, where m2 is of an unregistered node type; the loop feeds t. */
    const graph = {
        nodes: [n('s'), loop('L'), n('m1', 'm.m1', { parentId: 'L' }), n('m2', 'm.Gone', { parentId: 'L' }), n('t')],
        edges: [e('s', 'm1'), e('m1', 'm2'), e('L', 't')],
    };
    const play = (cachedIds: string[], target: string) => outcome(decidePlay(prepared(graph, ['m.Gone']), cacheOf(graph, cachedIds), target));
    const refusal = /^Could not start the partial run\. m\.Gone is not registered and cannot run\. Register it again, then try again\.$/;

    it('is allowed when the loop is fully cached, so the unregistered member is only reused', () => {
        assert.deepEqual(play(['s', 'L', 'm1', 'm2'], 't'), ['L', 'm1', 'm2', 's']);
    });

    it('is refused when the members are cached but the loop output the target needs is not: the loop runs again', () => {
        assert.match(play(['s', 'm1', 'm2'], 't') as string, refusal);
    });

    it('is refused when the loop is only partly cached: a loop is reused whole or run whole', () => {
        assert.match(play(['s', 'L', 'm1'], 't') as string, refusal);
        assert.match(play(['s', 'L', 'm2'], 't') as string, refusal);
    });

    it('is refused when only the node in front of the loop is cached', () => {
        assert.match(play(['s'], 't') as string, refusal);
    });

    it('is refused when nothing is cached', () => {
        assert.match(play([], 't') as string, refusal);
    });

    it('is refused for a loop member as target even when everything is cached, because the whole loop runs', () => {
        assert.match(play(['s', 'L', 'm1', 'm2'], 'm2') as string, refusal);
        assert.match(play(['s', 'L', 'm1', 'm2'], 'm1') as string, refusal);
        assert.match(play(['s'], 'm1') as string, refusal);
    });

    it('is allowed when the target lies outside the unregistered node and its loop', () => {
        assert.deepEqual(play([], 's'), []);
        assert.deepEqual(play(['s'], 's'), []);
    });

    it('is refused for the loop itself as target: running the loop executes its members', () => {
        assert.match(play(['s'], 'L') as string, refusal);
    });

    it('sends the platform exactly the results the check assumed reused: what is sent is what does not execute', () => {
        const everything = cacheOf(graph, ['s', 'L', 'm1', 'm2', 't']);
        const decision = decidePlay(prepared(graph, ['m.Gone']), everything, 't');
        assert.equal(decision.kind, 'start');
        const sent = Object.keys((decision as { nodeToOutputsMap: object }).nodeToOutputsMap);
        // The target is never sent as reused, whatever the cache holds, so it executes.
        assert.equal(sent.includes('t'), false);
        assert.deepEqual(sent.sort(), ['L', 'm1', 'm2', 's']);
    });
});

describe('a node behind a dropped ancestor executes, so a Play is judged by what is really sent', () => {
    /** a -> g -> t with g unregistered. */
    const chain = { nodes: [n('a'), n('g', 'm.Gone'), n('t')], edges: [e('a', 'g'), e('g', 't')] };

    it('is allowed when the cached unregistered node is reused with its ancestor', () => {
        const cache = cacheOf(chain, ['a', 'g']);
        assert.deepEqual(outcome(decidePlay(prepared(chain, ['m.Gone']), cache, 't')), ['a', 'g']);
    });

    it('is refused when the ancestor of a cached unregistered node has to run again: the platform runs the node too', () => {
        // a's result lacks the port g reads, so a runs again and g's cached result can no longer be trusted.
        const cache = cacheOf(chain, ['a', 'g'], (id) => (id === 'a' ? { other: ok() } : { out: ok() }));
        const message = outcome(decidePlay(prepared(chain, ['m.Gone']), cache, 't')) as string;
        assert.match(message, /m\.Gone is not registered and cannot run/);
    });

    it('is refused when the ancestor entry is stale (the node was edited since it ran)', () => {
        const cache = cacheOf(chain, ['a', 'g']);
        const edited = { nodes: [n('a', 'm.a', { data: { nodeModel: 'm.a', properties: { v: 2 }, outputs: { out: {} } } }), chain.nodes[1], chain.nodes[2]], edges: chain.edges };
        assert.match(outcome(decidePlay(prepared(edited, ['m.Gone']), cache, 't')) as string, /not registered/);
    });
});

describe('a Play without any unregistered node', () => {
    const chain = { nodes: [n('a'), n('b'), n('t')], edges: [e('a', 'b'), e('b', 't')] };

    it('starts and sends the reused results, or nothing when nothing is cached', () => {
        assert.deepEqual(outcome(decidePlay(prepared(chain, []), cacheOf(chain, ['a', 'b']), 't')), ['a', 'b']);
        assert.deepEqual(outcome(decidePlay(prepared(chain, []), emptyCache, 't')), []);
    });

    it('starts from the prepared graph, which is also what is handed back to be remembered for the run', () => {
        const decision = decidePlay(prepared(chain, []), emptyCache, 't');
        assert.equal(decision.kind, 'start');
        const { graph } = decision as { graph: { nodes: unknown; edges: unknown } };
        assert.equal(graph.nodes, chain.nodes);
        assert.equal(graph.edges, chain.edges);
    });
});

describe('a start whose preparation failed', () => {
    const chain = { nodes: [n('a'), n('t')], edges: [e('a', 't')] };
    const failed: Preparation<TestNode, TestEdge> = { error: 'The current definition of m.a could not be loaded because the API server could not be reached. Check that it is running, then try again.' };

    it('does not start a Play: nothing is selected or sent, and the reason is shown', () => {
        const decision = decidePlay(failed, cacheOf(chain, ['a']), 't');
        assert.deepEqual(decision, { kind: 'rejected', message: `Could not start the partial run. ${(failed as { error: string }).error}` });
    });

    it('does not start a full Run either, and gives the reason without a lead-in of its own', () => {
        assert.deepEqual(decideRun(failed), { kind: 'rejected', message: (failed as { error: string }).error });
    });
});

describe('decideRun', () => {
    const graph = { nodes: [n('a'), n('g', 'm.Gone')], edges: [e('a', 'g')] };

    it('refuses a full Run while any node is unregistered, because every node executes', () => {
        const decision = decideRun(prepared(graph, ['m.Gone']));
        assert.deepEqual(decision, { kind: 'rejected', message: 'm.Gone is not registered and cannot run. Register it again, then try again.' });
    });

    it('starts from the prepared nodes and edges when everything is registered', () => {
        const decision = decideRun(prepared(graph, []));
        assert.equal(decision.kind, 'start');
        assert.equal((decision as { nodes: unknown }).nodes, graph.nodes);
        assert.equal((decision as { edges: unknown }).edges, graph.edges);
    });
});
