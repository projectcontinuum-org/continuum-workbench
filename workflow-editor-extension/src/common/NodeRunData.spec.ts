import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { missingRunData, pickRunData } from './NodeRunData';

describe('NodeRunData', () => {
    it('picks every run display field except the status, and only those that are set', () => {
        const data = { status: 'SUCCESS', nodeProgress: { message: 'm' }, iterationCount: 0, maxIterations: 5, title: 'x', properties: {} };
        assert.deepEqual(pickRunData(data), { nodeProgress: { message: 'm' }, iterationCount: 0, maxIterations: 5 });
        assert.deepEqual(pickRunData(undefined), {});
        assert.deepEqual(pickRunData({ nodeProgress: null }), {});
    });

    it('adds only what the data lacks, so a live value is never overwritten', () => {
        const stored = { nodeProgress: { message: 'old' }, iterationCount: 4 };
        assert.deepEqual(missingRunData({ iterationCount: 0 }, stored), { nodeProgress: { message: 'old' } });
        assert.deepEqual(missingRunData({}, undefined), {});
    });
});
