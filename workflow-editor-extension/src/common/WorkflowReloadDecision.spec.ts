import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideReload, ReloadInput } from './WorkflowReloadDecision';

const base: ReloadInput = {
    content: '{"version":1}',
    syncedContent: undefined,
    refusedContent: undefined,
    hasWorkflow: false,
    parseOutcome: 'ok',
};

test('nothing loaded and the file is unsupported: the open is refused', () => {
    assert.equal(decideReload({ ...base, parseOutcome: 'unsupported' }), 'refuse-open');
});

test('a workflow is loaded and the file turns unsupported: the workflow is kept and saving blocked', () => {
    assert.equal(decideReload({ ...base, hasWorkflow: true, syncedContent: 'old', parseOutcome: 'unsupported' }), 'refuse-keep');
});

test('the same unsupported text reported again is ignored, whether or not a workflow is loaded', () => {
    for (const hasWorkflow of [false, true]) {
        assert.equal(decideReload({ ...base, hasWorkflow, refusedContent: base.content, parseOutcome: 'unsupported' }), 'ignore');
    }
});

test('a file that became readable again is loaded', () => {
    assert.equal(decideReload({ ...base, refusedContent: 'old refused text' }), 'load');
    assert.equal(decideReload({ ...base, hasWorkflow: true, syncedContent: 'old', refusedContent: 'old refused text' }), 'load');
});

test('text equal to the editor text ends the refusal, even when it is also the refused text', () => {
    assert.equal(decideReload({ ...base, hasWorkflow: true, syncedContent: base.content }), 'clear-refusal');
    assert.equal(
        decideReload({ ...base, hasWorkflow: true, syncedContent: base.content, refusedContent: base.content, parseOutcome: 'unsupported' }),
        'clear-refusal',
    );
});

test('a blank file is ignored before anything else is looked at', () => {
    assert.equal(decideReload({ ...base, content: '', syncedContent: '' }), 'ignore');
    assert.equal(decideReload({ ...base, content: '  \n', parseOutcome: 'unsupported' }), 'ignore');
});

test('text that cannot be read yet is ignored and leaves a refusal in place', () => {
    assert.equal(decideReload({ ...base, content: '{"vers', parseOutcome: 'unreadable', refusedContent: 'x' }), 'ignore');
});
