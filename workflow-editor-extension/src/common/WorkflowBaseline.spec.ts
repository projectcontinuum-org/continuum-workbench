import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { adoptRefreshedBaseline } from './WorkflowBaseline';

type Wf = { name: string; nodes: string[] };
const original: Wf = { name: 'w', nodes: ['old'] };
const fresh = ['new'];

describe('adoptRefreshedBaseline', () => {
    it('keeps everything when there is no baseline yet', () => {
        assert.equal(adoptRefreshedBaseline<string, Wf>({ hasUnsavedEdits: false }, fresh), 'unchanged');
    });
    it('keeps the baseline when the user has unsaved edits, so the edits are never overwritten or lost', () => {
        const unsaved = { name: 'w', nodes: ['edited'] };
        assert.equal(adoptRefreshedBaseline({ original, unsaved, hasUnsavedEdits: true }, fresh), 'unchanged');
    });
    it('adopts into both when only view state differs, so the document stays not edited', () => {
        const unsaved = { name: 'w', nodes: ['old+selected'] };
        const result = adoptRefreshedBaseline({ original, unsaved, hasUnsavedEdits: false }, fresh);
        assert.notEqual(result, 'unchanged');
        if (result !== 'unchanged') {
            assert.deepEqual(result.original.nodes, fresh);
            assert.deepEqual(result.unsaved?.nodes, fresh);
            assert.equal(result.original.name, 'w');
        }
    });
    it('adopts into the baseline of a clean document and leaves no unsaved copy', () => {
        const result = adoptRefreshedBaseline({ original, hasUnsavedEdits: false }, fresh);
        assert.notEqual(result, 'unchanged');
        if (result !== 'unchanged') {
            assert.deepEqual(result.original.nodes, fresh);
            assert.equal(result.unsaved, undefined);
        }
    });
    it('never mutates its input', () => {
        adoptRefreshedBaseline({ original, hasUnsavedEdits: false }, fresh);
        assert.deepEqual(original.nodes, ['old']);
    });
});
