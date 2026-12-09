import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyDefinitions, mergeNodeDefinition } from './NodeDefinitionMerge';
import { blockingFailures, clientErrorStatus, distinctNodeModels, unregisteredModels, openWarning, refreshNodeDefinitions, runBlockedMessage } from './NodeDefinitionRefresh';

const definition = {
    nodeModel: 'm.A', title: 'Registry title', description: 'new description', icon: 'new.svg',
    inputs: { in: { name: 'in', contentType: 'x' } }, outputs: { out: { name: 'out', contentType: 'y' } },
    propertiesSchema: { type: 'object', properties: { a: {}, b: {} } }, propertiesUISchema: { type: 'VerticalLayout' },
    properties: { a: 'registry default' },
};
const stale = () => ({
    id: 'n1', type: 'base', position: { x: 1, y: 2 }, parentId: 'loop',
    data: {
        nodeModel: 'm.A', title: 'My title', subTitle: 'mine', description: 'old', icon: 'old.svg',
        inputs: {}, outputs: {}, propertiesSchema: { type: 'object' }, propertiesUISchema: {},
        properties: { a: 'authored' }, retryOptions: { maximumAttempts: 2 }, status: 'SUCCESS', nodeProgress: { progressPercentage: 100 },
        iterationCount: 3, collapsed: true,
    },
});

describe('mergeNodeDefinition', () => {
    it('replaces only registry-owned fields and keeps everything else', () => {
        const node = stale();
        const merged = mergeNodeDefinition(node.data, definition);
        assert.equal(merged.description, 'new description');
        assert.deepEqual(merged.propertiesSchema, definition.propertiesSchema);
        assert.deepEqual(merged.inputs, definition.inputs);
        assert.equal(merged.title, 'My title');
        assert.equal(merged.subTitle, 'mine');
        assert.deepEqual(merged.properties, { a: 'authored' });
        assert.deepEqual(merged.retryOptions, { maximumAttempts: 2 });
        assert.equal(merged.status, 'SUCCESS');
        assert.equal(merged.iterationCount, 3);
        assert.equal(merged.collapsed, true);
        assert.equal(merged.nodeModel, 'm.A');
    });
    it('returns the same object when already fresh and removes fields the definition dropped', () => {
        const once = mergeNodeDefinition(stale().data, definition);
        assert.equal(mergeNodeDefinition(once, definition), once);
        const { icon, ...withoutIcon } = definition;
        assert.equal('icon' in mergeNodeDefinition(once, withoutIcon), false);
    });
});

describe('applyDefinitions', () => {
    it('keeps node identity, layout, parent and untouched nodes; same array when nothing changes', () => {
        const nodes: any[] = [stale(), { id: 'n2', data: { nodeModel: 'm.Unknown', title: 't' } }];
        const out = applyDefinitions(nodes, new Map([['m.A', definition]]));
        assert.equal(out[0].parentId, 'loop');
        assert.deepEqual(out[0].position, { x: 1, y: 2 });
        assert.equal(out[1], nodes[1]);
        assert.equal(applyDefinitions(out, new Map([['m.A', definition]])), out);
    });
});

describe('refreshNodeDefinitions', () => {
    const nodes = () => [stale(), { ...stale(), id: 'n2' }, { id: 'n3', data: { nodeModel: 'm.B', title: 'b', description: '' } }];
    it('looks up each distinct model once', async () => {
        const calls: string[] = [];
        const result = await refreshNodeDefinitions(nodes(), async (m) => { calls.push(m); return { ...definition, nodeModel: m }; }, 'best-effort');
        assert.deepEqual(calls.sort(), ['m.A', 'm.B']);
        assert.equal(result.changed, true);
        assert.equal(result.ok, true);
        assert.equal(result.nodes[1].data?.description, 'new description');
    });
    it('best-effort applies what it got and reports failures as warnings', async () => {
        const result = await refreshNodeDefinitions(nodes(), async (m) => {
            if (m === 'm.B') throw new Error('503');
            return definition;
        }, 'best-effort');
        assert.equal(result.ok, true);
        assert.equal(result.nodes[0].data?.description, 'new description');
        assert.deepEqual(result.failures.map((f) => [f.nodeModel, f.reason]), [['m.B', 'unavailable']]);
        assert.match(openWarning(result.failures)!, /m\.B/);
    });
    it('all-or-nothing applies nothing when the server cannot be asked', async () => {
        const input = nodes();
        const result = await refreshNodeDefinitions(input, async (m) => {
            if (m === 'm.B') throw new Error('503');
            return definition;
        }, 'all-or-nothing');
        assert.equal(result.ok, false);
        assert.equal(result.changed, false);
        assert.equal(result.nodes, input);
        assert.equal(input[0].data?.description, 'old');
        assert.equal(result.failures[0].reason, 'unavailable');
        assert.match(runBlockedMessage(result.failures), /m\.B/);
    });
    it('a lookup the server refused (4xx other than 404) blocks with an accurate message, not "unreachable"', async () => {
        const refused = (status: number) => Object.assign(new Error('x'), { status });
        const result = await refreshNodeDefinitions(nodes(), async (m) => {
            if (m === 'm.B') throw refused(403);
            return definition;
        }, 'all-or-nothing');
        assert.equal(result.ok, false);
        assert.deepEqual(result.failures.map((f) => [f.reason, f.status]), [['rejected', 403]]);
        const message = runBlockedMessage(result.failures);
        assert.match(message, /node definition lookup failed \(HTTP 403\) for m\.B/);
        assert.doesNotMatch(message, /reached/);
    });
    it('5xx and network errors keep the unreachable wording', async () => {
        const result = await refreshNodeDefinitions(nodes(), async (m) => {
            if (m === 'm.A') throw Object.assign(new Error('x'), { status: 503 });
            throw new Error('Network Error');
        }, 'all-or-nothing');
        assert.deepEqual(result.failures.map((f) => f.reason), ['unavailable', 'unavailable']);
        assert.match(runBlockedMessage(result.failures), /could not be reached/);
        assert.deepEqual(unregisteredModels([{ nodeModel: 'g', reason: 'missing', message: '' }]), ['g']);
        assert.equal(clientErrorStatus(Object.assign(new Error('x'), { status: 429 })), 429);
        assert.equal(clientErrorStatus(new Error('x')), undefined);
    });
    it('all-or-nothing does not block on an unregistered node: it keeps its saved definition and the rest is refreshed', async () => {
        const input = nodes();
        const result = await refreshNodeDefinitions(input, async (m) => (m === 'm.B' ? undefined : definition), 'all-or-nothing');
        assert.equal(result.ok, true);
        assert.equal(result.nodes[0].data?.description, 'new description');
        assert.equal(result.nodes[2], input[2]);
        assert.deepEqual(result.failures.map((f) => [f.nodeModel, f.reason]), [['m.B', 'missing']]);
        assert.deepEqual(blockingFailures(result.failures), []);
    });
    it('a lookup that takes too long counts as unavailable (blocks a run, warns on open)', async () => {
        const never = () => new Promise<undefined>(() => {});
        const run = await refreshNodeDefinitions(nodes(), never, 'all-or-nothing', { timeoutMs: 20 });
        assert.equal(run.ok, false);
        assert.match(run.failures[0].message, /timed out/);
        const open = await refreshNodeDefinitions(nodes(), never, 'best-effort', { timeoutMs: 20 });
        assert.equal(open.ok, true);
        assert.equal(open.changed, false);
        assert.deepEqual(open.failures.map((f) => f.reason), ['unavailable', 'unavailable']);
        assert.match(openWarning(open.failures)!, /m\.A.*m\.B/);
    });
    it('a lookup that answers in time is not affected by the timeout', async () => {
        const result = await refreshNodeDefinitions(nodes(), async () => definition, 'best-effort', { timeoutMs: 1000 });
        assert.equal(result.failures.length, 0);
    });
    it('all-or-nothing succeeds when everything resolves; empty workflow is ok', async () => {
        const ok = await refreshNodeDefinitions(nodes(), async () => definition, 'all-or-nothing');
        assert.equal(ok.ok, true);
        const none = await refreshNodeDefinitions([], async () => { throw new Error('never'); }, 'all-or-nothing');
        assert.deepEqual([none.ok, none.changed], [true, false]);
        assert.equal(openWarning([]), undefined);
    });
    it('ignores nodes without a model', () => {
        assert.deepEqual(distinctNodeModels([{ id: 'x', data: {} }, { id: 'y' }, { id: 'z', data: { nodeModel: 'm.A' } }]), ['m.A']);
    });
});
