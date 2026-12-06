import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isScheduleOfWorkflow, schedulesOfWorkflow } from './ScheduleOwnership';

const schedules = [
    { scheduleId: '1', name: 'Alpha', workflowName: 'foo' },
    { scheduleId: '2', name: 'Beta', workflowName: 'foo/bar' },
    { scheduleId: '3', name: 'Gamma', workflowName: 'other.cwf' },
    { scheduleId: '4', name: 'Delta', workflowName: 'foo' },
];

test('a schedule belongs to the workflow whose path equals its workflow name', () => {
    assert.equal(isScheduleOfWorkflow(schedules[0], 'foo'), true);
    assert.equal(isScheduleOfWorkflow(schedules[0], 'foo/bar'), false);
});

test('foo, foo/bar and other.cwf are told apart (no prefix matching)', () => {
    assert.deepEqual(schedulesOfWorkflow(schedules, 'foo').map(s => s.scheduleId), ['1', '4']);
    assert.deepEqual(schedulesOfWorkflow(schedules, 'foo/bar').map(s => s.scheduleId), ['2']);
    assert.deepEqual(schedulesOfWorkflow(schedules, 'other.cwf').map(s => s.scheduleId), ['3']);
});

test('the schedule label is never consulted: a schedule named like the workflow does not match', () => {
    const named = [{ scheduleId: '9', name: 'foo', workflowName: 'other.cwf' }];
    assert.deepEqual(schedulesOfWorkflow(named, 'foo'), []);
});

test('an empty list gives an empty list and the original order is kept', () => {
    assert.deepEqual(schedulesOfWorkflow([], 'foo'), []);
    assert.deepEqual(schedulesOfWorkflow([schedules[3], schedules[0]], 'foo').map(s => s.scheduleId), ['4', '1']);
});
