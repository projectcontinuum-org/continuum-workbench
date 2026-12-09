import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decideAfterLookup } from './ReloadAfterLookup';

const quiet = { generation: 2, currentGeneration: 2, hasUnsavedEdits: false, syncedBefore: 'a', syncedAfter: 'a' };

describe('decideAfterLookup', () => {
    it('applies when nothing happened while the lookups ran', () => {
        assert.equal(decideAfterLookup(quiet), 'apply');
    });
    it('drops a reload that a newer reload superseded', () => {
        assert.equal(decideAfterLookup({ ...quiet, currentGeneration: 3 }), 'drop');
        assert.equal(decideAfterLookup({ ...quiet, currentGeneration: 3, hasUnsavedEdits: true }), 'drop');
    });
    it('runs again when the user edited meanwhile, so the changed-on-disk prompt appears', () => {
        assert.equal(decideAfterLookup({ ...quiet, hasUnsavedEdits: true }), 'rerun');
    });
    it('runs again when the editor saved the file itself meanwhile', () => {
        assert.equal(decideAfterLookup({ ...quiet, syncedAfter: 'b' }), 'rerun');
    });
});
