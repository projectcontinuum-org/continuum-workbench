import { settingsDialogResetOffer } from './PartialRunMessages';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RESET_TO_CHANGE_SETTINGS_MESSAGE, playRejectedMessage } from './PartialRunMessages';

describe('PartialRunMessages', () => {
    it('prefixes a server rejection', () => {
        assert.equal(playRejectedMessage('nope'), 'Could not start the partial run. nope');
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
