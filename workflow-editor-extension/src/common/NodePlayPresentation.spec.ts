import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { idleRunState, reduceRunState, type EditorRunEvent, type EditorRunState } from './EditorRunState';
import { LOCKED_ACTION_MESSAGE, isEditorLocked, lockRefusal, runUnlessLocked } from './EditorLock';
import { LOCKED_PLAY_TOOLTIP, canReset, nodeHasOutputs, playTooltip, previewSource } from './NodePlayPresentation';

const apply = (state: EditorRunState, ...events: EditorRunEvent[]) => events.reduce(reduceRunState, state);
const starting = apply(idleRunState, { type: 'start-requested', targetNodeId: 'a', graphFingerprint: 'g' });
const running = apply(starting, { type: 'started', runId: 'r1' });
const snapshot = {
    nodes: [
        { id: 'ok', data: { status: 'SUCCESS' } },
        { id: 'warn', data: { status: 'WARNING' } },
        { id: 'bad', data: { status: 'FAILED' } },
        { id: 'skipped', data: { status: 'NOT_REQUESTED' } },
        { id: 'busy', data: { status: 'BUSY' } },
        { id: 'reused', data: { status: 'SUCCESS' } },
    ],
    edges: [],
};
const outputs = { ok: { out: { status: 'SUCCESS' } }, reused: { out: { status: 'SUCCESS' } }, bad: {} };
const ended = apply(running, { type: 'update', update: { executionUUID: 'r1', status: 'FINISHED', workflow: snapshot, nodeToOutputsMap: outputs } });

describe('isEditorLocked', () => {
    it('is locked by the active flag or by a run, and open otherwise', () => {
        assert.equal(isEditorLocked({ activeWorkflow: false, runState: idleRunState }), false);
        assert.equal(isEditorLocked({ activeWorkflow: undefined, runState: ended }), false);
        assert.equal(isEditorLocked({ activeWorkflow: true, runState: idleRunState }), true);
        assert.equal(isEditorLocked({ activeWorkflow: false, runState: starting }), true);
        assert.equal(isEditorLocked({ activeWorkflow: false, runState: running }), true);
        assert.equal(isEditorLocked({ activeWorkflow: true, runState: running }), true);
    });

    it('guards actions with one message', () => {
        assert.equal(lockRefusal(false), undefined);
        assert.equal(lockRefusal(true), LOCKED_ACTION_MESSAGE);
        const messages: string[] = [];
        let ran = 0;
        assert.equal(runUnlessLocked(true, () => ran++, (m) => messages.push(m)), false);
        assert.equal(runUnlessLocked(false, () => ran++, (m) => messages.push(m)), true);
        assert.equal(ran, 1);
        assert.deepEqual(messages, [LOCKED_ACTION_MESSAGE]);
    });
});

describe('playTooltip', () => {
    it('says what runs for each kind of node and explains the lock', () => {
        assert.equal(playTooltip({ isLoop: false, isLoopMember: false, isLocked: false }), 'Run up to this node');
        assert.equal(playTooltip({ isLoop: false, isLoopMember: true, isLocked: false }), 'Run the whole loop (this node is inside a loop)');
        assert.equal(playTooltip({ isLoop: true, isLoopMember: false, isLocked: false }), 'Run this loop');
        assert.equal(playTooltip({ isLoop: true, isLoopMember: true, isLocked: false }), 'Run the whole loop (this node is inside a loop)');
        assert.equal(playTooltip({ isLoop: false, isLoopMember: false, isLocked: true }), LOCKED_PLAY_TOOLTIP);
    });
});

describe('canReset', () => {
    it('is offered for executed nodes of an ended run only', () => {
        assert.equal(canReset('ok', ended), true);
        assert.equal(canReset('warn', ended), true);
        assert.equal(canReset('bad', ended), true);
        assert.equal(canReset('skipped', ended), false);
        assert.equal(canReset('busy', ended), false);
        assert.equal(canReset('unknown', ended), false);
    });

    it('is not offered while locked, idle, or after the node was reset', () => {
        assert.equal(canReset('ok', running), false);
        assert.equal(canReset('ok', starting), false);
        assert.equal(canReset('ok', idleRunState), false);
        assert.equal(canReset('ok', apply(ended, { type: 'reset', nodeIds: ['ok'] })), false);
    });
});

describe('nodeHasOutputs and previewSource', () => {
    it('offers outputs of executed and reused nodes but not of nodes without any', () => {
        assert.equal(nodeHasOutputs('ok', ended), true);
        assert.equal(nodeHasOutputs('reused', ended), true);
        assert.equal(nodeHasOutputs('bad', ended), false);
        assert.equal(nodeHasOutputs('skipped', ended), false);
        assert.equal(nodeHasOutputs('ok', idleRunState), false);
    });

    it('drops reset nodes from the preview', () => {
        const reset = apply(ended, { type: 'reset', nodeIds: ['ok'] });
        assert.equal(nodeHasOutputs('ok', reset), false);
        assert.deepEqual(Object.keys(previewSource(reset)?.nodeToOutputsMap ?? {}).sort(), ['bad', 'reused']);
    });

    it('uses the run id as workflow id and follows a running run', () => {
        assert.equal(previewSource(idleRunState), undefined);
        assert.equal(previewSource(running), undefined);
        const live = apply(running, { type: 'update', update: { executionUUID: 'r1', status: 'RUNNING', workflow: snapshot, nodeToOutputsMap: outputs } });
        const source = previewSource(live);
        assert.equal(source?.workflowId, 'r1');
        assert.equal(source?.snapshot, snapshot);
        assert.equal(nodeHasOutputs('ok', live), true);
    });
});

describe('previewSource workflowIdByNode', () => {
    it('carries the run to read each kept result from next to the previewed run', () => {
        const source = previewSource(ended, { ok: 'older-run' });
        assert.equal(source?.workflowId, 'r1');
        assert.deepEqual(source?.workflowIdByNode, { ok: 'older-run' });
    });

    it('is empty when every result belongs to the previewed run', () => {
        assert.deepEqual(previewSource(ended)?.workflowIdByNode, {});
    });
});
