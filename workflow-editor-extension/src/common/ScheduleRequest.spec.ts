import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCreateScheduleRequest } from './ScheduleRequest';

const nodes = [{ id: 'n1', position: { x: 0, y: 0 }, data: {} }];
const edges = [{ id: 'e1', source: 'n1', target: 'n2' }];

const base = {
    workflowPath: 'proj/sub/a.cwf',
    label: 'GreenOtter37',
    workflowVersion: 3,
    cronExpression: ' 0 9 * * * ',
    timeZone: 'Europe/Berlin',
    nodes,
    edges,
};

test('the schedule name is the label and the snapshot name is the real workflow path', () => {
    const request = buildCreateScheduleRequest(base);
    assert.equal(request.name, 'GreenOtter37');
    assert.equal(request.continuumWorkflowModel.name, 'proj/sub/a.cwf');
});

test('nothing in the request carries a .schedule suffix', () => {
    assert.ok(!JSON.stringify(buildCreateScheduleRequest(base)).includes('.schedule'));
});

test('version, cron, time zone, nodes and edges are passed through; the snapshot is inactive', () => {
    const request = buildCreateScheduleRequest(base);
    assert.equal(request.cronExpression, '0 9 * * *');
    assert.equal(request.timeZone, 'Europe/Berlin');
    assert.equal(request.continuumWorkflowModel.version, 3);
    assert.equal(request.continuumWorkflowModel.active, false);
    assert.equal(request.continuumWorkflowModel.nodes, nodes);
    assert.equal(request.continuumWorkflowModel.edges, edges);
});

test('the label is sanitized and a missing time zone stays unset', () => {
    const request = buildCreateScheduleRequest({ ...base, label: 'a-b/c d.e', timeZone: null });
    assert.equal(request.name, 'abcde');
    assert.equal(request.timeZone, undefined);
});
