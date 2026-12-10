import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BackgroundRefreshPorts, REFRESH_BROKE_MESSAGE, startBackgroundRefresh } from './BackgroundRefresh';
import { applyDefinitions, NodeDataLike, NodeLike } from './NodeDefinitionMerge';
import { DefinitionLookupCancelledError, openWarning, RefreshFailure, RefreshResult } from './NodeDefinitionRefresh';

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function resultOf(parts: Partial<RefreshResult<NodeLike>> & { definitions?: Map<string, NodeDataLike> }): RefreshResult<NodeLike> {
    return { nodes: [], changed: false, failures: [], ok: true, lookedUpModels: [], definitions: new Map(), ...parts };
}

/** Ports that record what happened; `answer`/`fail` settle the refresh the way the network would. */
function recordingPorts(overrides: Partial<BackgroundRefreshPorts<NodeLike>> = {}) {
    let answer!: (result: RefreshResult<NodeLike>) => void;
    let fail!: (error: unknown) => void;
    const calls = { refreshed: 0, applied: [] as Array<ReadonlyMap<string, NodeDataLike>>, warnings: [] as string[], reports: [] as unknown[] };
    let current = true;
    const ports: BackgroundRefreshPorts<NodeLike> = {
        refresh: () => {
            calls.refreshed++;
            return new Promise<RefreshResult<NodeLike>>((resolve, reject) => { answer = resolve; fail = reject; });
        },
        isCurrent: () => current,
        apply: (definitions) => { calls.applied.push(definitions); },
        warn: (message) => { calls.warnings.push(message); },
        report: (error) => { calls.reports.push(error); },
        ...overrides,
    };
    return { ports, calls, answer: (result: RefreshResult<NodeLike>) => answer(result), fail: (error: unknown) => fail(error), close: () => { current = false; } };
}

const nodes: NodeLike[] = [{ id: '1', data: { nodeModel: 'm.a' } }];

describe('startBackgroundRefresh: opening does not wait', () => {
    it('returns at once and starts the lookups, however long the network takes', () => {
        const run = recordingPorts();
        const returned = startBackgroundRefresh(nodes, run.ports);
        assert.equal(returned, undefined);
        assert.equal(run.calls.refreshed, 1);
        assert.deepEqual(run.calls.applied, []);
        assert.deepEqual(run.calls.warnings, []);
    });

    it('applies the definitions when the answer arrives', async () => {
        const run = recordingPorts();
        startBackgroundRefresh(nodes, run.ports);
        const definitions = new Map([['m.a', { description: 'fresh' }]]);
        run.answer(resultOf({ definitions, changed: true }));
        await flush();
        assert.equal(run.calls.applied.length, 1);
        assert.equal(run.calls.applied[0], definitions);
        assert.deepEqual(run.calls.warnings, []);
    });

    it('applies what could be fetched and warns about what could not (a non-blocking warning)', async () => {
        const run = recordingPorts();
        startBackgroundRefresh(nodes, run.ports);
        const failures: RefreshFailure[] = [{ nodeModel: 'm.b', reason: 'unavailable', message: 'down' }];
        run.answer(resultOf({ definitions: new Map([['m.a', { description: 'fresh' }]]), failures }));
        await flush();
        assert.equal(run.calls.applied.length, 1);
        assert.deepEqual(run.calls.warnings, [openWarning(failures)]);
    });

    it('only warns when no definition could be fetched', async () => {
        const run = recordingPorts();
        startBackgroundRefresh(nodes, run.ports);
        run.answer(resultOf({ failures: [{ nodeModel: 'm.a', reason: 'missing', message: 'none' }] }));
        await flush();
        assert.deepEqual(run.calls.applied, []);
        assert.equal(run.calls.warnings.length, 1);
    });

    it('says nothing when everything is already current', async () => {
        const run = recordingPorts();
        startBackgroundRefresh(nodes, run.ports);
        run.answer(resultOf({}));
        await flush();
        assert.deepEqual(run.calls.applied, []);
        assert.deepEqual(run.calls.warnings, []);
    });
});

describe('startBackgroundRefresh: an editor that is gone', () => {
    it('drops the answer when the editor was closed or replaced meanwhile', async () => {
        const run = recordingPorts();
        startBackgroundRefresh(nodes, run.ports);
        run.close();
        run.answer(resultOf({ definitions: new Map([['m.a', { description: 'fresh' }]]), failures: [{ nodeModel: 'm.b', reason: 'unavailable', message: 'down' }] }));
        await flush();
        assert.deepEqual(run.calls.applied, []);
        assert.deepEqual(run.calls.warnings, []);
    });

    it('stays silent when the lookups were cancelled because the editor closed', async () => {
        const run = recordingPorts();
        startBackgroundRefresh(nodes, run.ports);
        run.fail(new DefinitionLookupCancelledError());
        await flush();
        assert.deepEqual(run.calls.warnings, []);
        assert.deepEqual(run.calls.reports, []);
    });

    it('stays silent about an unexpected error when the editor is gone anyway', async () => {
        const run = recordingPorts();
        startBackgroundRefresh(nodes, run.ports);
        run.close();
        run.fail(new Error('boom'));
        await flush();
        assert.deepEqual(run.calls.warnings, []);
    });
});

describe('startBackgroundRefresh: something unexpected breaks', () => {
    it('keeps the saved definitions, reports the error and warns without blocking', async () => {
        const run = recordingPorts();
        startBackgroundRefresh(nodes, run.ports);
        const error = new Error('boom');
        run.fail(error);
        await flush();
        assert.deepEqual(run.calls.reports, [error]);
        assert.deepEqual(run.calls.warnings, [REFRESH_BROKE_MESSAGE]);
        assert.deepEqual(run.calls.applied, []);
    });

    it('treats a throwing apply the same way and never rejects to the caller', async () => {
        const run = recordingPorts({ apply: () => { throw new Error('apply failed'); } });
        startBackgroundRefresh(nodes, run.ports);
        run.answer(resultOf({ definitions: new Map([['m.a', { description: 'fresh' }]]) }));
        await flush();
        assert.deepEqual(run.calls.warnings, [REFRESH_BROKE_MESSAGE]);
    });

    it('treats a refresh that throws at once like any other failure', async () => {
        const warnings: string[] = [];
        startBackgroundRefresh(nodes, {
            refresh: () => { throw new Error('immediately'); },
            isCurrent: () => true,
            apply: () => undefined,
            warn: (message) => warnings.push(message),
        });
        await flush();
        assert.deepEqual(warnings, [REFRESH_BROKE_MESSAGE]);
    });
});

describe('merging a late answer into the editor as it is now', () => {
    const saved: NodeLike = { id: '1', position: { x: 0, y: 0 }, data: { nodeModel: 'm.a', title: 'Saved', properties: { limit: 1 }, description: 'old', inputs: [] } };
    const definitions = new Map<string, NodeDataLike>([['m.a', { description: 'new', inputs: [{ id: 'in' }] }]]);

    it('keeps the edits made while the lookups were running and takes the new definition', async () => {
        let editor: ReadonlyArray<NodeLike> = [saved];
        const ports: BackgroundRefreshPorts<NodeLike> = {
            refresh: async () => resultOf({ definitions }),
            isCurrent: () => true,
            apply: (fetched) => { editor = applyDefinitions(editor, fetched); },
            warn: () => undefined,
        };
        startBackgroundRefresh([saved], ports);
        // The user drags the node, renames it, changes a property and adds another node before the answer is handled.
        editor = [
            { ...saved, position: { x: 40, y: 20 }, data: { ...saved.data, title: 'Renamed', properties: { limit: 9 } } },
            { id: '2', data: { nodeModel: 'm.a', title: 'New one', description: 'old' } },
        ];
        await flush();
        assert.deepEqual(editor[0].position, { x: 40, y: 20 });
        assert.equal(editor[0].data?.title, 'Renamed');
        assert.deepEqual(editor[0].data?.properties, { limit: 9 });
        assert.equal(editor[0].data?.description, 'new');
        assert.deepEqual(editor[0].data?.inputs, [{ id: 'in' }]);
        assert.equal(editor[1].data?.description, 'new');
        assert.equal(editor[1].data?.title, 'New one');
    });

    it('does not resurrect a node the user deleted while the lookups were running', async () => {
        let editor: ReadonlyArray<NodeLike> = [saved];
        startBackgroundRefresh([saved], {
            refresh: async () => resultOf({ definitions }),
            isCurrent: () => true,
            apply: (fetched) => { editor = applyDefinitions(editor, fetched); },
            warn: () => undefined,
        });
        editor = [];
        await flush();
        assert.deepEqual(editor, []);
    });

    it('leaves the saved nodes untouched (a refreshed copy is made, never a mutation)', async () => {
        const before = JSON.stringify(saved);
        let editor: ReadonlyArray<NodeLike> = [saved];
        startBackgroundRefresh([saved], {
            refresh: async () => resultOf({ definitions }),
            isCurrent: () => true,
            apply: (fetched) => { editor = applyDefinitions(editor, fetched); },
            warn: () => undefined,
        });
        await flush();
        assert.equal(JSON.stringify(saved), before);
        assert.notEqual(editor[0], saved);
    });
});
