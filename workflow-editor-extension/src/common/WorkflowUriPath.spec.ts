import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workflowUriSegments } from './WorkflowUriPath';

test('a relative workflow path is split into its folders and file', () => {
    assert.deepEqual(workflowUriSegments('examples/text-cleanup.cwf'), ['examples', 'text-cleanup.cwf']);
});

test('a leading slash and empty segments are dropped', () => {
    assert.deepEqual(workflowUriSegments('/systest/run1//wf.cwf'), ['systest', 'run1', 'wf.cwf']);
});

test('a workflow in the root has one segment', () => {
    assert.deepEqual(workflowUriSegments('wf.cwf'), ['wf.cwf']);
});

test('a name with a colon is never read as a URL scheme', () => {
    assert.deepEqual(workflowUriSegments('a:b/c.cwf'), ['a:b', 'c.cwf']);
});

test('a storage-style URL is not given special treatment: it is only a path', () => {
    assert.deepEqual(workflowUriSegments('s3://bucket/project/wf.cwf'), ['s3:', 'bucket', 'project', 'wf.cwf']);
});
