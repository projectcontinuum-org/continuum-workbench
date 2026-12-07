import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    MANUAL_RUN_GROUP_LABEL,
    UNLABELLED_SCHEDULED_GROUP_LABEL,
    runGroupFilter,
    runGroupKey,
    runGroupLabel,
    runGroupsOf,
    unlabelledRunGroups,
} from './RunGroups';

const ID_A = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const ID_B = '4fa85f64-5717-4562-b3fc-2c963f66afa6';

test('the manual group is selected with =isnull=true, never ==null', () => {
    const filter = runGroupFilter('proj/a.cwf', { kind: 'manual' });
    assert.equal(filter, 'workflowUri=="proj/a.cwf";scheduleId=isnull=true');
    assert.ok(!filter.includes('==null'));
});

test('a schedule group is selected by the quoted schedule id', () => {
    assert.equal(
        runGroupFilter('proj/a.cwf', { kind: 'schedule', scheduleId: ID_A, label: 'GreenOtter37' }),
        `workflowUri=="proj/a.cwf";scheduleId=="${ID_A}"`,
    );
});

test('the unlabelled scheduled group is selected with =isnotnull=true', () => {
    assert.equal(
        runGroupFilter('proj/a.cwf', { kind: 'scheduled-unlabelled' }),
        'workflowUri=="proj/a.cwf";scheduleId=isnotnull=true',
    );
});

test('special characters in the workflow path stay inside the quoted value', () => {
    const filter = runGroupFilter('a";x==1,y/b.cwf', { kind: 'manual' });
    assert.equal(filter, 'workflowUri=="a\\";x==1,y/b.cwf";scheduleId=isnull=true');
});

test('a label never reaches a filter', () => {
    const filter = runGroupFilter('w.cwf', { kind: 'schedule', scheduleId: ID_A, label: 'SECRETLABEL' });
    assert.ok(!filter.includes('SECRETLABEL'));
});

test('the time fragment is appended with ; and in parentheses', () => {
    const time = 'updatedAt>="2026-01-01T00:00:00.000Z";updatedAt<="2026-02-01T00:00:00.000Z"';
    assert.equal(
        runGroupFilter('w.cwf', { kind: 'manual' }, time),
        `workflowUri=="w.cwf";scheduleId=isnull=true;(${time})`,
    );
    assert.equal(
        runGroupFilter('w.cwf', { kind: 'schedule', scheduleId: ID_A, label: 'x' }, time),
        `workflowUri=="w.cwf";scheduleId=="${ID_A}";(${time})`,
    );
    assert.equal(runGroupFilter('w.cwf', { kind: 'manual' }, ''), 'workflowUri=="w.cwf";scheduleId=isnull=true');
});

test('a time fragment with an OR (,) stays inside its parentheses and cannot widen the query', () => {
    const filter = runGroupFilter('w.cwf', { kind: 'manual' }, 'updatedAt>="a",updatedAt<="b"');
    assert.equal(filter, 'workflowUri=="w.cwf";scheduleId=isnull=true;(updatedAt>="a",updatedAt<="b")');
    // Every `,` sits after the last opening parenthesis: nothing outside the group can be OR-ed.
    assert.ok(!filter.slice(0, filter.indexOf('(')).includes(','));
});

test('groups are sorted by label ignoring case, then id, with the manual group last', () => {
    const groups = runGroupsOf([
        { scheduleId: 'c', name: 'beta', workflowName: 'w.cwf' },
        { scheduleId: 'a', name: 'Alpha', workflowName: 'w.cwf' },
        { scheduleId: 'z', name: 'same', workflowName: 'w.cwf' },
        { scheduleId: 'y', name: 'Same', workflowName: 'w.cwf' },
    ], 'w.cwf');
    assert.deepEqual(groups.map(runGroupKey), ['a', 'c', 'y', 'z', 'manual']);
    assert.deepEqual(groups.map(runGroupLabel), ['Alpha', 'beta', 'Same', 'same', MANUAL_RUN_GROUP_LABEL]);
});

test('two schedules with one label are two groups with distinct keys', () => {
    const groups = runGroupsOf([
        { scheduleId: ID_A, name: 'Nightly', workflowName: 'w.cwf' },
        { scheduleId: ID_B, name: 'Nightly', workflowName: 'w.cwf' },
    ], 'w.cwf');
    const keys = groups.map(runGroupKey);
    assert.equal(new Set(keys).size, 3);
    assert.deepEqual(keys, [ID_A, ID_B, 'manual']);
});

test('a schedule of another workflow gets no group; a workflow without schedules has only the manual group', () => {
    const groups = runGroupsOf([{ scheduleId: ID_A, name: 'x', workflowName: 'w.cwf/other' }], 'w.cwf');
    assert.deepEqual(groups, [{ kind: 'manual' }]);
    assert.deepEqual(runGroupsOf([], 'w.cwf'), [{ kind: 'manual' }]);
});

test('without a schedule list the groups are manual and scheduled runs, with generic captions', () => {
    const groups = unlabelledRunGroups();
    assert.deepEqual(groups.map(runGroupKey), ['manual', 'scheduled']);
    assert.deepEqual(groups.map(runGroupLabel), [MANUAL_RUN_GROUP_LABEL, UNLABELLED_SCHEDULED_GROUP_LABEL]);
});

test('the captions are the agreed texts', () => {
    assert.equal(MANUAL_RUN_GROUP_LABEL, '(manual / deleted schedules)');
    assert.equal(UNLABELLED_SCHEDULED_GROUP_LABEL, '(scheduled runs)');
});
