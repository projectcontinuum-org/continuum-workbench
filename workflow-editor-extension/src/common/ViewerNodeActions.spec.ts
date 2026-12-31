import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IBaseNodeData, INodeToOutputsMap } from '@continuum/core';
import { nodeHasViewableOutputs, buildReadOnlyNodeDialogProps } from './ViewerNodeActions';
import { LOOP_NODE_MODEL } from './LoopTopology';

/**
 * Build an output map with plain (untyped) values cast to the map type. `nodeHasViewableOutputs`
 * inspects only the keys of each node's entry, never the output values, so the values need not
 * carry valid `MimeTypes`/`IData` fields. The cast lets the spec avoid importing `@continuum/core`
 * at runtime while staying type-safe at compile time.
 */
function outputsMap(map: Record<string, Record<string, unknown>>): INodeToOutputsMap {
    return map as unknown as INodeToOutputsMap;
}

test('nodeHasViewableOutputs: a node with one output key is viewable', () => {
    assert.equal(nodeHasViewableOutputs('node-1', outputsMap({ 'node-1': { out1: {} } })), true);
});

test('nodeHasViewableOutputs: a node absent from the map is not viewable', () => {
    assert.equal(nodeHasViewableOutputs('node-2', outputsMap({ 'node-1': { out1: {} } })), false);
});

test('nodeHasViewableOutputs: a node mapped to an empty object is not viewable', () => {
    assert.equal(nodeHasViewableOutputs('node-1', outputsMap({ 'node-1': {} })), false);
});

test('nodeHasViewableOutputs: an empty map reports nothing viewable', () => {
    assert.equal(nodeHasViewableOutputs('node-1', outputsMap({})), false);
});

test('nodeHasViewableOutputs: a node with multiple output keys is viewable', () => {
    assert.equal(nodeHasViewableOutputs('node-1', outputsMap({ 'node-1': { out1: {}, out2: {} } })), true);
});

test('buildReadOnlyNodeDialogProps: the dialog is open and read-only', () => {
    const props = buildReadOnlyNodeDialogProps(makeNodeData(), 'node-1');
    assert.equal(props.open, true);
    assert.equal(props.readOnly, true);
});

test('buildReadOnlyNodeDialogProps: uses the node properties and schema', () => {
    const dataSchema = { type: 'object', properties: { name: { type: 'string' } } };
    const uiSchema = { type: 'VerticalLayout' };
    const nodeData = makeNodeData({ properties: { name: 'test' }, propertiesSchema: dataSchema, propertiesUISchema: uiSchema });
    const props = buildReadOnlyNodeDialogProps(nodeData, 'node-1');
    assert.deepEqual(props.initialData, { name: 'test' });
    assert.deepEqual(props.dataSchema, dataSchema);
    assert.deepEqual(props.uiSchema, uiSchema);
});

test('buildReadOnlyNodeDialogProps: missing properties default to empty objects', () => {
    const nodeData = makeNodeData({ properties: undefined, propertiesSchema: undefined, propertiesUISchema: undefined });
    const props = buildReadOnlyNodeDialogProps(nodeData, 'node-1');
    assert.deepEqual(props.initialData, {});
    assert.deepEqual(props.dataSchema, {});
    assert.equal(props.uiSchema, undefined);
});

test('buildReadOnlyNodeDialogProps: a non-loop node keeps its retry options', () => {
    const retryOptions = { maximumAttempts: 10, initialIntervalSeconds: 5 };
    const nodeData = makeNodeData({ retryOptions });
    const props = buildReadOnlyNodeDialogProps(nodeData, 'node-1');
    assert.equal(props.isLoop, false);
    assert.deepEqual(props.initialRetryOptions, retryOptions);
});

test('buildReadOnlyNodeDialogProps: a non-loop node with no retry options gets an empty object', () => {
    const nodeData = makeNodeData({ retryOptions: undefined });
    const props = buildReadOnlyNodeDialogProps(nodeData, 'node-1');
    assert.deepEqual(props.initialRetryOptions, {});
});

test('buildReadOnlyNodeDialogProps: a loop node has empty retry options and isLoop set', () => {
    const retryOptions = { maximumAttempts: 10, initialIntervalSeconds: 5 };
    const nodeData = makeNodeData({ nodeModel: LOOP_NODE_MODEL, retryOptions });
    const props = buildReadOnlyNodeDialogProps(nodeData, 'loop-1');
    assert.equal(props.isLoop, true);
    assert.deepEqual(props.initialRetryOptions, {});
});

test('buildReadOnlyNodeDialogProps: does not include validation keys that would fire a server validate call', () => {
    const props = buildReadOnlyNodeDialogProps(makeNodeData(), 'node-1');
    const keys = Object.keys(props);
    assert.equal(keys.includes('validationWorkflow'), false, 'must not set validationWorkflow');
    assert.equal(keys.includes('validationNodeId'), false, 'must not set validationNodeId');
    assert.equal(keys.includes('flowVariableOutputs'), false, 'must not set flowVariableOutputs');
});

test('buildReadOnlyNodeDialogProps: onSave is a no-op and onClose is a no-op by default', () => {
    const props = buildReadOnlyNodeDialogProps(makeNodeData(), 'node-1');
    assert.doesNotThrow(() => props.onSave());
    assert.doesNotThrow(() => props.onClose());
});

/**
 * Build a minimal node-data object with optional overrides.
 * Uses a type-only import of `IBaseNodeData` so the spec compiles against the real type without
 * importing `@continuum/core` at runtime (type-only imports are erased by the compiler).
 */
function makeNodeData(overrides: Partial<IBaseNodeData> = {}): IBaseNodeData {
    return {
        id: 'node-1',
        description: '',
        title: 'Test Node',
        nodeModel: 'org.test.Normalizer',
        ...overrides,
    };
}
