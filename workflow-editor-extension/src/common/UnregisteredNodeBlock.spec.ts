import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fullRunBlock, playBlock, unregisteredBlockMessage } from './UnregisteredNodeBlock';
import type { GraphLike } from './LoopTopology';

const n = (id: string, nodeModel: string, title = id) => ({ id, type: 'BaseNode', data: { nodeModel, title } });
const e = (source: string, target: string) => ({ source, target, sourceHandle: 'out', targetHandle: 'in' });

/** a -> b -> c, plus an unrelated x. b is of the unregistered type `m.Gone`. */
const nodes = [n('a', 'm.A'), n('b', 'm.Gone', 'Broken'), n('c', 'm.C'), n('x', 'm.X')];
const graph = { nodes, edges: [e('a', 'b'), e('b', 'c')] } as unknown as GraphLike;

describe('fullRunBlock', () => {
    it('blocks when any node type is unregistered and names the node', () => {
        const message = fullRunBlock(nodes, ['m.Gone'])!;
        assert.match(message, /Broken \(m\.Gone\)/);
        assert.match(message, /Register it again/);
    });
    it('does not block when every node type is registered (expired ones are not unregistered)', () => {
        assert.equal(fullRunBlock(nodes, []), undefined);
    });
    it('blocks even when the unregistered node is unrelated to anything else', () => {
        assert.notEqual(fullRunBlock([n('x', 'm.Gone')], ['m.Gone']), undefined);
    });
});

describe('playBlock', () => {
    it('blocks when the unregistered node would execute (it is the target)', () => {
        assert.match(playBlock(nodes, graph, 'b', new Set(), ['m.Gone'])!, /Broken/);
    });
    it('blocks when the unregistered node is an ancestor without a reused result', () => {
        assert.match(playBlock(nodes, graph, 'c', new Set(['a']), ['m.Gone'])!, /Broken/);
    });
    it('does not block when the unregistered node is only reused from cached results', () => {
        assert.equal(playBlock(nodes, graph, 'c', new Set(['a', 'b']), ['m.Gone']), undefined);
    });
    it('does not block when the unregistered node is outside the play', () => {
        assert.equal(playBlock(nodes, graph, 'a', new Set(), ['m.Gone']), undefined);
        assert.equal(playBlock(nodes, graph, 'x', new Set(), ['m.Gone']), undefined);
    });
    it('does not block when nothing is unregistered', () => {
        assert.equal(playBlock(nodes, graph, 'c', new Set(), []), undefined);
    });
});

describe('unregisteredBlockMessage', () => {
    it('names several nodes and says they must be registered again', () => {
        const message = unregisteredBlockMessage([n('b', 'm.Gone', 'm.Gone'), n('d', 'm.Also', 'Other')]);
        assert.match(message, /m\.Gone, Other \(m\.Also\) are not registered/);
        assert.match(message, /Register them again/);
    });
    it('is a complete sentence without a lead-in, because the place that shows it names what could not start', () => {
        assert.doesNotMatch(unregisteredBlockMessage([n('b', 'm.Gone', 'm.Gone')]), /^Not started/);
        assert.equal(unregisteredBlockMessage([n('b', 'm.Gone', 'm.Gone')]), 'm.Gone is not registered and cannot run. Register it again, then try again.');
        assert.equal(unregisteredBlockMessage([n('b', 'm.Gone', 'Broken')]), 'Broken (m.Gone) is not registered and cannot run. Register it again, then try again.');
    });
});
