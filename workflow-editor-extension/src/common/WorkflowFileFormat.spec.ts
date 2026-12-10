import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkflowFile, restoreRunCache, serializeWorkflowFile, trustedCache } from './WorkflowFileFormat';
import { emptyCache, evict, record, select, type NodeToOutputsMap, type PartialRunCache } from './PartialRunCache';
import { cacheHasResult, resultlessAncestorViolations } from './RunResultInvariant';
import type { FingerprintGraph } from './NodeFingerprint';

const n = (id: string, properties: Record<string, unknown> = { v: 1 }) => ({
    id, type: 'BaseNode', position: { x: 0, y: 0 }, data: { nodeModel: `m.${id}`, properties, outputs: { out: {} } },
});
const e = (source: string, target: string) => ({ source, target, sourceHandle: 'out', targetHandle: 'in' });
const ok = () => ({ status: 'SUCCESS', contentType: 'x', data: { location: 'opaque://' } });

/** a -> b -> c */
const workflowOf = (bProps: Record<string, unknown> = { v: 1 }) => ({
    version: 1, name: 'w', active: false,
    nodes: [n('a'), n('b', bProps), n('c')],
    edges: [e('a', 'b'), e('b', 'c')],
});

function cacheAfterRun(graph: FingerprintGraph): PartialRunCache {
    const statuses = { a: 'SUCCESS', b: 'SUCCESS', c: 'SUCCESS' };
    const outputs: NodeToOutputsMap = { a: { out: ok() }, b: { out: ok() }, c: { out: ok() } };
    return record(emptyCache, {
        graph, targetNodeId: 'c', nodeStatuses: statuses, nodeToOutputsMap: outputs, runId: 'run-1',
        nodeRunData: { b: { nodeProgress: { percentage: 100 } } },
    });
}

describe('parseWorkflowFile', () => {
    it('reads the old format: the whole file is the workflow and there are no results', () => {
        const parsed = parseWorkflowFile(JSON.stringify(workflowOf()));
        assert.deepEqual(parsed.workflow, workflowOf());
        assert.equal(parsed.storedRunCache, undefined);
        assert.equal(restoreRunCache(parsed.storedRunCache, parsed.workflow).entries.size, 0);
    });

    it('reads the new format: the workflow and the stored results', () => {
        const wf = workflowOf();
        const text = serializeWorkflowFile(wf, cacheAfterRun(wf));
        const parsed = parseWorkflowFile(text);
        assert.deepEqual(parsed.workflow, wf);
        assert.deepEqual(Object.keys(parsed.storedRunCache as object).sort(), ['a', 'b', 'c']);
    });

    it('tolerates unknown top-level keys and a wrapped file without results', () => {
        const parsed = parseWorkflowFile(JSON.stringify({ workflow: workflowOf(), somethingNew: [1, 2] }));
        assert.deepEqual(parsed.workflow, workflowOf());
        assert.equal(parsed.storedRunCache, undefined);
    });

    it('treats a file with its own nodes as a workflow even when it has a stray workflow key', () => {
        const stray = { ...workflowOf(), workflow: { nodes: [] } };
        assert.deepEqual(parseWorkflowFile(JSON.stringify(stray)).workflow, stray);
    });

    it('still throws on text that is not JSON, as before', () => {
        assert.throws(() => parseWorkflowFile('{oops'));
    });
});

describe('round trip', () => {
    it('restores every result with its status, run, fingerprint and run data', () => {
        const wf = workflowOf();
        const cache = cacheAfterRun(wf);
        const parsed = parseWorkflowFile(serializeWorkflowFile(wf, cache));
        const restored = restoreRunCache(parsed.storedRunCache, parsed.workflow);
        assert.deepEqual([...restored.entries], [...cache.entries]);
        assert.equal(restored.entries.get('b')?.runId, 'run-1');
        assert.deepEqual(restored.entries.get('b')?.runData, { nodeProgress: { percentage: 100 } });
    });

    it('writes the wrapped format even when there are no results', () => {
        const written = JSON.parse(serializeWorkflowFile(workflowOf(), emptyCache));
        assert.deepEqual(written, { nodeToOutputsMap: {}, workflow: workflowOf() });
    });

    it('a restored cache sends the same results to the next Play as the original', () => {
        const wf = workflowOf();
        const cache = cacheAfterRun(wf);
        const parsed = parseWorkflowFile(serializeWorkflowFile(wf, cache));
        const restored = restoreRunCache(parsed.storedRunCache, parsed.workflow);
        assert.deepEqual(select(restored, wf, 'c'), select(cache, wf, 'c'));
        assert.deepEqual(Object.keys(select(restored, wf, 'c')).sort(), ['a', 'b']);
    });

    it('a reset node and everything below it are not written', () => {
        const wf = workflowOf();
        const text = serializeWorkflowFile(wf, evict(cacheAfterRun(wf), ['b', 'c']));
        assert.deepEqual(Object.keys(JSON.parse(text).nodeToOutputsMap), ['a']);
    });
});

describe('stale and dropped results', () => {
    it('an edited node and everything below it are dropped when the file is opened', () => {
        const stored = JSON.parse(serializeWorkflowFile(workflowOf(), cacheAfterRun(workflowOf()))).nodeToOutputsMap;
        const edited = workflowOf({ v: 2 });
        assert.deepEqual([...restoreRunCache(stored, edited).entries.keys()], ['a']);
    });

    it('an edited node is not written either, so a stale result never reaches the file', () => {
        const cache = cacheAfterRun(workflowOf());
        const text = serializeWorkflowFile(workflowOf({ v: 2 }), cache);
        assert.deepEqual(Object.keys(JSON.parse(text).nodeToOutputsMap), ['a']);
    });

    it('a result of a node that no longer exists is dropped', () => {
        const stored = JSON.parse(serializeWorkflowFile(workflowOf(), cacheAfterRun(workflowOf()))).nodeToOutputsMap;
        stored.gone = stored.a;
        assert.equal(restoreRunCache(stored, workflowOf()).entries.has('gone'), false);
    });

    it('a result whose ancestor has none is dropped, whatever its own fingerprint says', () => {
        const wf = workflowOf();
        const stored = JSON.parse(serializeWorkflowFile(wf, cacheAfterRun(wf))).nodeToOutputsMap;
        delete stored.a;
        assert.equal(restoreRunCache(stored, wf).entries.size, 0);
        delete stored.b;
        stored.a = JSON.parse(serializeWorkflowFile(wf, cacheAfterRun(wf))).nodeToOutputsMap.a;
        assert.deepEqual([...restoreRunCache(stored, wf).entries.keys()], ['a']);
    });

    it('whatever is restored or written never has a result above an ancestor without one', () => {
        const wf = workflowOf();
        const stored = JSON.parse(serializeWorkflowFile(wf, cacheAfterRun(wf))).nodeToOutputsMap;
        delete stored.b;
        for (const restored of [restoreRunCache(stored, wf), trustedCache(cacheAfterRun(workflowOf({ v: 3 })), wf)]) {
            assert.deepEqual(resultlessAncestorViolations(wf, cacheHasResult(restored, wf)), []);
        }
    });
});

describe('malformed results never stop the workflow', () => {
    const wf = workflowOf();
    const good = () => JSON.parse(serializeWorkflowFile(wf, cacheAfterRun(wf))).nodeToOutputsMap;

    it('ignores a map that is not an object', () => {
        for (const bad of [null, 5, 'x', [], true]) {
            assert.equal(restoreRunCache(bad, wf).entries.size, 0);
        }
    });

    it('drops entries of the wrong shape and keeps the sound ones', () => {
        const stored = good();
        stored.c = 'nope';
        stored.b = { ...stored.b, outputs: 'nope' };
        assert.deepEqual([...restoreRunCache(stored, wf).entries.keys()], ['a']);
    });

    it('drops entries without a fingerprint, a usable status, a run id or a reusable output', () => {
        for (const patch of [{ fingerprint: undefined }, { status: 'FAILED' }, { status: undefined }, { runId: undefined }, { runId: '' },
            { outputs: {} }, { outputs: { $error: ok() } }, { outputs: { out: { status: 'FAILED' } } }]) {
            const stored = good();
            stored.a = { ...stored.a, ...patch };
            assert.equal(restoreRunCache(stored, wf).entries.size, 0, JSON.stringify(patch));
        }
    });

    it('keeps an entry whose run data is unreadable, without the run data', () => {
        const stored = good();
        stored.b = { ...stored.b, runData: 'nope' };
        const restored = restoreRunCache(stored, wf);
        assert.equal(restored.entries.has('b'), true);
        assert.equal(restored.entries.get('b')?.runData, undefined);
    });

    it('a file whose results are garbage still yields the workflow', () => {
        const parsed = parseWorkflowFile(JSON.stringify({ nodeToOutputsMap: 12, workflow: wf }));
        assert.deepEqual(parsed.workflow, wf);
        assert.equal(restoreRunCache(parsed.storedRunCache, parsed.workflow).entries.size, 0);
    });
});
