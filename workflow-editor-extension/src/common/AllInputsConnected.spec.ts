import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { allInputsConnected } from './NodePlayPresentation';

const node = (id: string, inputs?: Record<string, unknown>) => ({ id, data: { inputs } });
const edge = (target: string, targetHandle: string) => ({ target, targetHandle });

describe('allInputsConnected (Play is offered only then)', () => {
    it('a node without inputs is always ready', () => {
        assert.equal(allInputsConnected('a', [node('a'), node('b', {})], []), true);
        assert.equal(allInputsConnected('b', [node('b', {})], []), true);
        assert.equal(allInputsConnected('missing', [], []), true);
    });
    it('is ready when every input port has an incoming edge', () => {
        const nodes = [node('t', { left: {}, right: {} })];
        assert.equal(allInputsConnected('t', nodes, [edge('t', 'left'), edge('t', 'right')]), true);
    });
    it('is not ready while one port has no edge, or the edge goes to another node or port', () => {
        const nodes = [node('t', { left: {}, right: {} })];
        assert.equal(allInputsConnected('t', nodes, [edge('t', 'left')]), false);
        assert.equal(allInputsConnected('t', nodes, [edge('other', 'right'), edge('t', 'left')]), false);
        assert.equal(allInputsConnected('t', nodes, [edge('t', 'left'), edge('t', 'nope')]), false);
        assert.equal(allInputsConnected('t', nodes, []), false);
    });
    it('every declared port is required (the port model has no optional flag)', () => {
        const nodes = [node('t', { only: { name: 'only', contentType: 'x', optional: true } })];
        assert.equal(allInputsConnected('t', nodes, []), false);
    });
    it('a loop uses its own input ports; edges to its members do not count', () => {
        const nodes = [{ id: 'L', type: 'Loop', data: { inputs: { in: {} } } }, { id: 'm', parentId: 'L', data: { inputs: { in: {} } } }];
        assert.equal(allInputsConnected('L', nodes, [edge('m', 'in')]), false);
        assert.equal(allInputsConnected('L', nodes, [edge('L', 'in')]), true);
        assert.equal(allInputsConnected('L', [{ id: 'L', data: {} }], []), true);
    });
    it('reacts to an added or removed edge (pure function of the current edges)', () => {
        const nodes = [node('t', { in: {} })];
        assert.equal(allInputsConnected('t', nodes, []), false);
        assert.equal(allInputsConnected('t', nodes, [edge('t', 'in')]), true);
    });
});
