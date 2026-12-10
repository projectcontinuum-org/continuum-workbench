import { settingsDialogResetOffer } from './PartialRunMessages';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RESET_TO_CHANGE_SETTINGS_MESSAGE, playRejectedMessage, startFailureReason } from './PartialRunMessages';

describe('PartialRunMessages', () => {
    it('prefixes a server rejection', () => {
        assert.equal(playRejectedMessage('nope'), 'Could not start the partial run. nope');
    });
});

describe('startFailureReason', () => {
    it('uses the message of an unexpected error', () => {
        assert.equal(startFailureReason(new Error('socket closed')), 'socket closed');
        assert.equal(startFailureReason('plain text'), 'plain text');
    });
    it('never leaves the user with an empty reason', () => {
        for (const empty of [new Error(''), new Error('   '), '', undefined, null]) {
            assert.equal(startFailureReason(empty), 'An unexpected error occurred.');
        }
    });
    it('reads well after both lead-ins', () => {
        assert.equal(playRejectedMessage(startFailureReason(new Error('boom'))), 'Could not start the partial run. boom');
    });
});

describe('settings of a node that holds a result', () => {
    it('tells the user to reset the node, in exactly these words', () => {
        assert.equal(RESET_TO_CHANGE_SETTINGS_MESSAGE, 'Reset the node to change settings');
    });
});

describe('settings dialog reset offer', () => {
    it('is offered while the node holds a result and no run owns the editor', () => {
        assert.deepEqual(settingsDialogResetOffer({ isLocked: false, holdsResult: true }), { notice: RESET_TO_CHANGE_SETTINGS_MESSAGE, canReset: true });
    });
    it('is not offered without a result or while a run locks the editor', () => {
        assert.deepEqual(settingsDialogResetOffer({ isLocked: false, holdsResult: false }), { canReset: false });
        assert.deepEqual(settingsDialogResetOffer({ isLocked: true, holdsResult: true }), { canReset: false });
    });
});
