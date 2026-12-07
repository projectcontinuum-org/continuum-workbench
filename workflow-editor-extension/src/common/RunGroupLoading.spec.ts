import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RunGroup, runGroupKey } from './RunGroups';
import { RunsPage } from './RunsPage';
import { RunGroupSource, loadRunGroups } from './RunGroupLoading';

const schedules = [
    { scheduleId: 'b', name: 'Beta', workflowName: 'w.cwf' },
    { scheduleId: 'a', name: 'Alpha', workflowName: 'w.cwf' },
    { scheduleId: 'x', name: 'Elsewhere', workflowName: 'other.cwf' },
];

function page(content: string[], totalPages = 1): RunsPage<string> {
    return { content, number: 0, size: 10, totalElements: content.length, totalPages };
}

/** A fake source: `runs` maps a group key to the page it returns (or an Error to throw). */
function fakeSource(
    runs: Record<string, RunsPage<string> | Error>,
    scheduleList: typeof schedules | Error = schedules,
): RunGroupSource<string> & { calls: { group: RunGroup; page: number }[] } {
    const calls: { group: RunGroup; page: number }[] = [];
    return {
        calls,
        async listSchedules() {
            if (scheduleList instanceof Error) throw scheduleList;
            return scheduleList;
        },
        async listRuns(group, pageNumber) {
            calls.push({ group, page: pageNumber });
            const outcome = runs[runGroupKey(group)];
            if (outcome === undefined) return page([]);
            if (outcome instanceof Error) throw outcome;
            return outcome;
        },
    };
}

test('two schedules and the manual group give three groups in display order', async () => {
    const source = fakeSource({ a: page(['a1']), b: page(['b1', 'b2']), manual: page(['m1']) });
    const result = await loadRunGroups(source, 'w.cwf');
    assert.deepEqual(result.groups.map(g => runGroupKey(g.group)), ['a', 'b', 'manual']);
    assert.deepEqual(result.groups.map(g => g.runs), [['a1'], ['b1', 'b2'], ['m1']]);
    assert.deepEqual(result.groupErrors, []);
    assert.equal(result.scheduleListError, undefined);
});

test('a schedule of another workflow is not queried', async () => {
    const source = fakeSource({});
    await loadRunGroups(source, 'w.cwf');
    assert.deepEqual(source.calls.map(c => runGroupKey(c.group)).sort(), ['a', 'b', 'manual']);
});

test('a group without runs is dropped', async () => {
    const source = fakeSource({ a: page(['a1']) });
    const result = await loadRunGroups(source, 'w.cwf');
    assert.deepEqual(result.groups.map(g => runGroupKey(g.group)), ['a']);
});

test('hasMore is true when the group has more than one page', async () => {
    const source = fakeSource({ a: page(['a1'], 3), manual: page(['m1'], 1) });
    const result = await loadRunGroups(source, 'w.cwf');
    assert.deepEqual(result.groups.map(g => g.hasMore), [true, false]);
});

test('page 0 is requested with the group itself, so "Load more" can ask the same group for page + 1', async () => {
    const source = fakeSource({ a: page(['a1'], 2) });
    const result = await loadRunGroups(source, 'w.cwf');
    assert.ok(source.calls.every(c => c.page === 0));
    const loaded = result.groups[0].group;
    assert.deepEqual(loaded, { kind: 'schedule', scheduleId: 'a', label: 'Alpha' });
    const queried = source.calls.find(c => runGroupKey(c.group) === 'a')!.group;
    assert.equal(queried, loaded);
});

test('a failing schedule list gives the manual and the generic scheduled group and reports the error', async () => {
    const boom = new Error('schedule list failed');
    const source = fakeSource({ manual: page(['m1']), scheduled: page(['s1', 's2']) }, boom);
    const result = await loadRunGroups(source, 'w.cwf');
    assert.deepEqual(result.groups.map(g => runGroupKey(g.group)), ['manual', 'scheduled']);
    assert.deepEqual(result.groups.map(g => g.group.kind), ['manual', 'scheduled-unlabelled']);
    assert.equal(result.scheduleListError, boom);
});

test('one failing group query leaves the other groups and is reported', async () => {
    const boom = new Error('query failed');
    const source = fakeSource({ a: boom, b: page(['b1']), manual: page(['m1']) });
    const result = await loadRunGroups(source, 'w.cwf');
    assert.deepEqual(result.groups.map(g => runGroupKey(g.group)), ['b', 'manual']);
    assert.equal(result.groupErrors.length, 1);
    assert.equal(runGroupKey(result.groupErrors[0].group), 'a');
    assert.equal(result.groupErrors[0].error, boom);
});

test('a workflow without schedules and without runs has no groups', async () => {
    const result = await loadRunGroups(fakeSource({}, []), 'w.cwf');
    assert.deepEqual(result.groups, []);
});
