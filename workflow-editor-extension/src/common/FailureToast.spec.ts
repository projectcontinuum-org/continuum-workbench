import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failureToastText } from './FailureToast';

test('an error that already says what failed is shown as is, without a second prefix', () => {
    assert.equal(
        failureToastText('terminate workflow', new Error('Failed to terminate workflow: 404 Not Found')),
        'Failed to terminate workflow: 404 Not Found'
    );
});

test('an error without the prefix gets it', () => {
    assert.equal(failureToastText('cancel workflow', new Error('Failed to fetch')), 'Failed to cancel workflow: Failed to fetch');
});

test('a rejected value that is not an Error is shown with the prefix', () => {
    assert.equal(failureToastText('cancel workflow', 'boom'), 'Failed to cancel workflow: boom');
});

test('the prefix is matched per action: a cancel error is not mistaken for a terminate error', () => {
    assert.equal(
        failureToastText('terminate workflow', new Error('Failed to cancel workflow: 500 Internal Server Error')),
        'Failed to terminate workflow: Failed to cancel workflow: 500 Internal Server Error'
    );
});
