import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isReadableOutputReference } from './NodeOutputAddress';

const WORKFLOW_ID = '3f1c2b9e-7a44-4d0b-9c51-1e2f3a4b5c6d';
const EXECUTION_FOLDER = '1764770000000-a1b2c3d4';

test('a stored reference with the four-segment shape is readable', () => {
    assert.equal(isReadableOutputReference(`{remote}${WORKFLOW_ID}/node-1/${EXECUTION_FOLDER}/output.out1.parquet`), true);
});

test('a scheduled run id with colons in the run folder is still a readable reference', () => {
    const scheduledId = 'nightly-2026-11-22T01:00:00Z';
    assert.equal(isReadableOutputReference(`{remote}${scheduledId}/n/${EXECUTION_FOLDER}/output.p.parquet`), true);
});

test('a port id that contains dots is kept whole in the file name', () => {
    assert.equal(isReadableOutputReference(`{remote}${WORKFLOW_ID}/n/${EXECUTION_FOLDER}/output.table.v2.parquet`), true);
});

test('the run folder may hold any id (the caller passes the run id, never this segment)', () => {
    // Runs stored before outputs moved to the workflow id have a Temporal run id in that segment.
    const oldRunId = '9a8b7c6d-0000-4111-8222-333344445555';
    assert.equal(isReadableOutputReference(`{remote}${oldRunId}/node-1/${EXECUTION_FOLDER}/output.out1.parquet`), true);
});

test('a value that is not a string is not readable (for example the error object of a failed node)', () => {
    for (const value of [undefined, null, 42, true, { message: 'boom' }, ['{remote}a/n/f/output.p.parquet']]) {
        assert.equal(isReadableOutputReference(value), false, JSON.stringify(value));
    }
});

test('error text stored instead of a reference is not readable', () => {
    assert.equal(isReadableOutputReference('java.lang.IllegalStateException: column "x" not found'), false);
    assert.equal(isReadableOutputReference(`${WORKFLOW_ID}/n/${EXECUTION_FOLDER}/output.p.parquet`), false, 'no {remote} prefix');
});

test('a reference with the wrong number of segments is not readable', () => {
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
        assert.equal(isReadableOutputReference(reference), false, reference);
    }
});

test('a reference with an execution folder of an earlier build, without the folder, is not readable', () => {
    // Only the current 4-segment shape is a valid stored reference; the 3-segment shape of an earlier build is not.
    assert.equal(isReadableOutputReference(`{remote}${WORKFLOW_ID}/node-1/output.out1.parquet`), false);
    assert.equal(isReadableOutputReference(`{remote}9a8b7c6d-0000-4111-8222-333444445555/node-1/output.out1.parquet`), false);
});

test('an empty or dot-only execution folder makes the reference not readable', () => {
    for (const executionFolder of ['', '.', '..']) {
        const reference = `{remote}${WORKFLOW_ID}/n/${executionFolder}/output.p.parquet`;
        assert.equal(isReadableOutputReference(reference), false, reference);
    }
});

test('an empty or dot-only segment makes the reference not readable', () => {
    for (const reference of [
        `{remote}/n/${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}${WORKFLOW_ID}//${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}${WORKFLOW_ID}/../${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}${WORKFLOW_ID}/./${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}../n/${EXECUTION_FOLDER}/output.p.parquet`,
        `{remote}${WORKFLOW_ID}/n//output.p.parquet`,
    ]) {
        assert.equal(isReadableOutputReference(reference), false, reference);
    }
});

test('a file name that is not output.<port>.<ext> makes the reference not readable', () => {
    for (const fileName of ['output.parquet', 'output..parquet', 'output...parquet', 'input.p.parquet', 'output.p.', 'p.parquet', 'output']) {
        assert.equal(isReadableOutputReference(`{remote}${WORKFLOW_ID}/n/${EXECUTION_FOLDER}/${fileName}`), false, fileName);
    }
});
