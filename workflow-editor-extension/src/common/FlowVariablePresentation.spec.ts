/**
 * Presentation of the server's flow-variable answer (mocked responses) and the request the editor builds.
 * The editor itself does no flow-variable merging.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildFlowVariablesQuery,
    builderOperatorsForType,
    choiceDescription,
    choicesFromResponse,
    flowVariablesErrorHint,
    flowVariablesQueryKey,
    rowsFromResponse,
    valueTypeOf,
    FlowVariablesResponseLike,
} from './FlowVariablePresentation';
import { builderFieldsWithChoices, adaptRulesToFields } from './LoopConditionQuery';
import { dataPortIds, deepEqual, ownFlowVariables } from './FlowVariables';

const response = (over: Partial<FlowVariablesResponseLike> = {}): FlowVariablesResponseLike => ({
    variables: [
        { name: 'iteration', value: null, type: 'number', sourceNodeId: 'loop', scope: 'builtin', origin: 'set' },
        { name: 'zeta', value: 'x', type: 'string', sourceNodeId: 'a', scope: 'upstream', origin: 'inherited' },
        { name: 'alpha', value: 3, type: 'number', sourceNodeId: 'b', scope: 'loop-carried', origin: 'overridden', inheritedValue: 1 },
    ],
    conflicts: [],
    onlyBuiltIn: false,
    someAncestorNotRun: false,
    ...over,
});

describe('choicesFromResponse', () => {
    it('lists iteration first, then by name, mapping scope to origin', () => {
        const { choices } = choicesFromResponse(response(), (id) => (id === 'a' ? 'Table A' : undefined));
        assert.deepEqual(choices.map((c) => c.name), ['iteration', 'alpha', 'zeta']);
        assert.equal(choices[0].origin, 'built-in');
        assert.equal(choices[1].origin, 'loop');
        assert.deepEqual(choices[2].setBy, { nodeId: 'a', title: 'Table A' });
        assert.deepEqual(choices[1].setBy, { nodeId: 'b', title: 'b' });
        assert.equal(choices[2].type, 'string');
    });
    it('still offers iteration when the server omitted it and passes the hint flags', () => {
        const result = choicesFromResponse(response({ variables: [], onlyBuiltIn: true, someAncestorNotRun: true }));
        assert.deepEqual(result.choices.map((c) => c.name), ['iteration']);
        assert.equal(result.onlyBuiltIn, true);
        assert.equal(result.someUpstreamNotRun, true);
    });
    it('maps unknown types to unknown and describes choices', () => {
        assert.equal(valueTypeOf('list'), 'unknown');
        const { choices } = choicesFromResponse(response());
        assert.match(choiceDescription(choices[2]), /string = x, from a/);
        assert.match(choiceDescription(choices[1]), /set in the loop/);
        assert.match(choiceDescription(choices[0]), /current iteration/);
    });
});

describe('rowsFromResponse', () => {
    it('keeps origin and the overridden inherited value, sorted by name', () => {
        const rows = rowsFromResponse(response());
        assert.deepEqual(rows.map((r) => r.name), ['alpha', 'iteration', 'zeta']);
        assert.equal(rows[0].origin, 'overridden');
        assert.equal(rows[0].inheritedValue, 1);
        assert.equal('inheritedValue' in rows[2], false);
    });
});

describe('hints and operators', () => {
    it('offers type-aware operators', () => {
        assert.deepEqual(builderOperatorsForType('boolean'), ['==', '!=']);
        assert.equal(builderOperatorsForType('number').length, 6);
        assert.equal(builderOperatorsForType('unknown').length, 6);
    });
    it('puts the cause in the error hint', () => {
        assert.match(flowVariablesErrorHint('404 Not Found'), /404 Not Found/);
    });
});

describe('request', () => {
    const wf = { nodes: [{ id: 'a', data: { inputs: {} } }, { id: 'b', data: { inputs: { in: {} } } }], edges: [{ source: 'a', target: 'b' }] };
    it('reduces outputs to the variable port and keeps entries of nodes that ran', () => {
        const q = buildFlowVariablesQuery(wf, 'b', {
            a: { out: { data: 'big' }, $variable: { data: { x: 1 } } },
            b: { out: {} },
            c: undefined,
        });
        assert.deepEqual(q.nodeToOutputsMap, { a: { $variable: { data: { x: 1 } } }, b: {} });
        assert.equal(q.targetNodeId, 'b');
    });
    it('keys ignore positions but react to edges, target and variables', () => {
        const base = flowVariablesQueryKey(buildFlowVariablesQuery(wf, 'b', {}));
        const moved = { ...wf, nodes: wf.nodes.map((n) => ({ ...n, position: { x: 9, y: 9 } })) };
        assert.equal(flowVariablesQueryKey(buildFlowVariablesQuery(moved, 'b', {})), base);
        assert.notEqual(flowVariablesQueryKey(buildFlowVariablesQuery({ ...wf, edges: [] }, 'b', {})), base);
        assert.notEqual(flowVariablesQueryKey(buildFlowVariablesQuery(wf, 'a', {})), base);
        assert.notEqual(flowVariablesQueryKey(buildFlowVariablesQuery(wf, 'b', { a: { $variable: { data: { x: 2 } } } })), base);
    });
});

describe('request body the server accepts', () => {
    it('fills the fields the server requires on nodes and edges and keeps given values', () => {
        const q = buildFlowVariablesQuery(
            { name: 'wf', version: 3, nodes: [{ id: 'a', type: 'x', selected: true, width: 5, data: { inputs: {} } }, { id: 'b' }], edges: [{ id: 'e', source: 'a', target: 'b', sourceHandle: 'out' }] },
            'b', {});
        const [a, b] = q.workflow.nodes;
        assert.equal(a.selected, true);
        assert.equal(a.width, 5);
        assert.deepEqual(b, { id: 'b', type: '', position: { x: 0, y: 0 }, data: {}, selected: false, width: 0, height: 0 });
        assert.deepEqual(q.workflow.edges[0], { id: 'e', source: 'a', target: 'b', sourceHandle: 'out', targetHandle: '' });
        assert.equal(q.workflow.name, 'wf');
        assert.equal(q.workflow.version, 3);
    });
    it('accepts a run-snapshot-shaped graph with only id and data', () => {
        const q = buildFlowVariablesQuery({ nodes: [{ id: 'a', data: { status: 'DONE' } }], edges: [] }, 'a', {});
        assert.equal(q.workflow.nodes[0].selected, false);
        assert.equal(q.workflow.name, '');
        assert.equal(q.workflow.version, 0);
    });
});

describe('builder fields with server choices', () => {
    const empty = { combinator: 'and' as const, rules: [] };
    it('offers every choice with its type and adapts a retargeted rule', () => {
        const { choices } = choicesFromResponse(response());
        const fields = builderFieldsWithChoices(empty, choices);
        assert.deepEqual(fields.map((f) => f.name), ['iteration', 'alpha', 'zeta']);
        assert.equal(fields.find((f) => f.name === 'alpha')?.fieldType, 'number');
        const previous = { combinator: 'and' as const, rules: [{ field: 'zeta', operator: '==', value: 'x', literalType: 'string' as const }] };
        const next = { combinator: 'and' as const, rules: [{ ...previous.rules[0], field: 'alpha' }] };
        const adapted = adaptRulesToFields(next as never, previous as never, fields);
        assert.equal((adapted.rules[0] as { literalType: string }).literalType, 'integer');
    });
});

describe('own-output helpers', () => {
    it('reads own variables, data ports and structural equality', () => {
        assert.deepEqual(ownFlowVariables({ $variable: { data: { a: 1, b: null } } }), { a: 1 });
        assert.deepEqual(ownFlowVariables(undefined), {});
        assert.deepEqual(dataPortIds({ out: {}, $variable: {}, $error: {} }), ['$error', 'out']);
        assert.equal(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }), true);
        assert.equal(deepEqual({ a: 1 }, { a: 2 }), false);
    });
});
