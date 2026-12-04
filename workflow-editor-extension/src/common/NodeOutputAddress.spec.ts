import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nodeOutputAddress } from './NodeOutputAddress';

const WORKFLOW_ID = '3f1c2b9e-7a44-4d0b-9c51-1e2f3a4b5c6d';
const EXECUTION_FOLDER = '1764770000000-a1b2c3d4';

test('a stored reference becomes the address of its node and port under the given workflow id', () => {
    assert.deepEqual(nodeOutputAddress(WORKFLOW_ID, `{remote}${WORKFLOW_ID}/node-1/${EXECUTION_FOLDER}/output.out1.parquet`), {
        workflowId: WORKFLOW_ID,
        nodeId: 'node-1',
        outputId: 'out1',
    });
});

test('the workflow id comes from the caller, never from the first segment of the reference', () => {
    // Runs stored before outputs moved to the workflow id have a Temporal run id in that segment.
    const oldRunId = '9a8b7c6d-0000-4111-8222-333344445555';
    assert.deepEqual(nodeOutputAddress(WORKFLOW_ID, `{remote}${oldRunId}/node-1/${EXECUTION_FOLDER}/output.out1.parquet`), {
        workflowId: WORKFLOW_ID,
        nodeId: 'node-1',
        outputId: 'out1',
    });
});

test('a scheduled run id with colons is passed through unchanged', () => {
    const scheduledId = 'nightly-2026-11-22T01:00:00Z';
    assert.equal(nodeOutputAddress(scheduledId, `{remote}${scheduledId}/n/${EXECUTION_FOLDER}/output.p.parquet`)?.workflowId, scheduledId);
});

test('a port id that contains dots is kept whole; only the file extension is dropped', () => {
    assert.equal(nodeOutputAddress(WORKFLOW_ID, `{remote}${WORKFLOW_ID}/n/${EXECUTION_FOLDER}/output.table.v2.parquet`)?.outputId, 'table.v2');
});

test('an empty or dot-only workflow id gives no address', () => {
    for (const workflowId of ['', '.', '..']) {
        assert.equal(nodeOutputAddress(workflowId, `{remote}${WORKFLOW_ID}/n/${EXECUTION_FOLDER}/output.p.parquet`), undefined, JSON.stringify(workflowId));
    }
});

test('a value that is not a string gives no address (for example the error object of a failed node)', () => {
    for (const value of [undefined, null, 42, true, { message: 'boom' }, ['{remote}a/n/f/output.p.parquet']]) {
        assert.equal(nodeOutputAddress(WORKFLOW_ID, value), undefined, JSON.stringify(value));
    }
});

test('error text stored instead of a reference gives no address', () => {
    assert.equal(nodeOutputAddress(WORKFLOW_ID, 'java.lang.IllegalStateException: column "x" not found'), undefined);
    assert.equal(nodeOutputAddress(WORKFLOW_ID, `${WORKFLOW_ID}/n/${EXECUTION_FOLDER}/output.p.parquet`), undefined, 'no {remote} prefix');
});

test('a reference with the wrong number of segments gives no address', () => {
    for (const reference of [
        '{remote}',
        '{remote}n/output.p.parquet',
        `{remote}${WORKFLOW_ID}/n`,
        // A reference without the execution folder (an earlier build's 3-segment shape) is no longer a valid shape.
        `{remote}${WORKFLOW_ID}/n/output.p.parquet`,
        `{remote}base/${WORKFLOW_ID}/n/exec-1/output.p.parquet`,
        `{remote}a/b/${WORKFLOW_ID}/n/exec-1/output.p.parquet`,
        `{remote}${WORKFLOW_ID}/n/${EXECUTION_FOLDER}/output.p.parquet/`,
    ]) {
        assert.equal(nodeOutputAddress(WORKFLOW_ID, reference), undefined, reference);
    }
});

test('a reference with an execution folder of an earlier build, without the folder, is rejected as malformed', () => {
    // Only the current 4-segment shape is a valid stored reference; the 3-segment shape of an earlier build is not.
    assert.equal(nodeOutputAddress(WORKFLOW_ID, `{remote}${WORKFLOW_ID}/node-1/output.out1.parquet`), undefined);
    assert.equal(nodeOutputAddress(WORKFLOW_ID, `{remote}9a8b7c6d-0000-4111-8222-333344445555/node-1/output.out1.parquet`), undefined);
});

test('a scheduled run id and a dotted port id work with the execution folder', () => {
    const scheduledId = 'nightly-2026-11-22T01:00:00Z';
    assert.deepEqual(nodeOutputAddress(scheduledId, `{remote}${scheduledId}/n/exec-1/output.table.v2.parquet`), {
        workflowId: scheduledId,
        nodeId: 'n',
        outputId: 'table.v2',
    });
});

test('an empty or dot-only execution folder gives no address', () => {
    for (const executionFolder of ['', '.', '..']) {
        const reference = `{remote}${WORKFLOW_ID}/n/${executionFolder}/output.p.parquet`;
        assert.equal(nodeOutputAddress(WORKFLOW_ID, reference), undefined, reference);
    }
});

test('an empty or dot-only segment gives no address', () => {
    for (const reference of [
        `{remote}/n/${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}${WORKFLOW_ID}//${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}${WORKFLOW_ID}/../${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}${WORKFLOW_ID}/./${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}../n/${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}${WORKFLOW_ID}/n//output.p.parquet`,
    ]) {
        assert.equal(nodeOutputAddress(WORKFLOW_ID, reference), undefined, reference);
    }
});

test('a file name that is not output.<port>.<ext> gives no address', () => {
    for (const fileName of ['output.parquet', 'output..parquet', 'output...parquet', 'input.p.parquet', 'output.p.', 'p.parquet', 'output']) {
        assert.equal(nodeOutputAddress(WORKFLOW_ID, `{remote}${WORKFLOW_ID}/n/${EXECUTION_FOLDER}/${fileName}`), undefined, fileName);
    }
});
