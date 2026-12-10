import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isTerminalStatus } from './AwaitFinalStatus';
import {
    canRequestStop,
    idleRunState,
    isRunLocked,
    reduceRunState,
    type EditorRunEvent,
    type EditorRunState,
    type RunSnapshot,
} from './EditorRunState';

const snapshot = (status = 'BUSY'): RunSnapshot => ({ nodes: [{ id: 'a', data: { status } }], edges: [] });
const apply = (state: EditorRunState, ...events: EditorRunEvent[]) => events.reduce(reduceRunState, state);
const start: EditorRunEvent = { type: 'start-requested', targetNodeId: 'a', graphFingerprint: 'g1' };
const running = () => apply(idleRunState, start, { type: 'started', runId: 'r1' });
const endedState = () => apply(running(), {
    type: 'update',
    update: { executionUUID: 'r1', status: 'FINISHED', workflow: snapshot('SUCCESS'), nodeToOutputsMap: { a: { out: { status: 'SUCCESS' } } } },
});

describe('reduceRunState lifecycle', () => {
    it('locks while starting and running, unlocks when ended', () => {
        const starting = apply(idleRunState, start);
        assert.equal(starting.kind, 'starting');
        assert.equal(isRunLocked(starting), true);
        assert.equal(isRunLocked(running()), true);
        assert.equal(isRunLocked(endedState()), false);
        assert.equal(isRunLocked(idleRunState), false);
    });

    it('a failed start returns to idle', () => {
        assert.equal(apply(idleRunState, start, { type: 'start-failed', message: 'no' }).kind, 'idle');
    });

    it('a failed start keeps the previous run visible', () => {
        const previous = endedState();
        const after = apply(previous, start, { type: 'start-failed', message: 'no' });
        assert.equal(after, previous);
    });

    it('a second start is ignored while locked', () => {
        const state = running();
        assert.equal(reduceRunState(state, { ...start, targetNodeId: 'b' }), state);
    });

    it('stores snapshot and outputs from live updates', () => {
        const state = apply(running(), { type: 'update', update: { executionUUID: 'r1', status: 'RUNNING', workflow: snapshot() } });
        assert.equal(state.kind, 'running');
        assert.equal(state.kind === 'running' && state.status, 'RUNNING');
        assert.equal(state.kind === 'running' && state.snapshot?.nodes.length, 1);
    });

    it('ignores updates of another run', () => {
        const state = running();
        assert.equal(reduceRunState(state, { type: 'update', update: { executionUUID: 'other', status: 'FINISHED' } }), state);
    });

    it('only a final status ends the run, and a late non-final update never overwrites it', () => {
        const finished = endedState();
        assert.equal(finished.kind, 'ended');
        assert.equal(reduceRunState(finished, { type: 'update', update: { executionUUID: 'r1', status: 'RUNNING' } }), finished);
        for (const status of ['FINISHED', 'FAILED', 'CANCELLED', 'TERMINATED']) {
            assert.equal(apply(running(), { type: 'update', update: { executionUUID: 'r1', status } }).kind, 'ended', status);
        }
        for (const status of ['PENDING', 'RUNNING', 'CANCELLING', 'WARNING', 'TERMINATING']) {
            assert.equal(apply(running(), { type: 'update', update: { executionUUID: 'r1', status } }).kind, 'running', status);
        }
    });

    it('a final read ends the run only for a final status of the same run', () => {
        assert.equal(apply(running(), { type: 'final-read', runId: 'r1', status: 'FAILED', snapshot: snapshot('FAILED') }).kind, 'ended');
        assert.equal(apply(running(), { type: 'final-read', runId: 'r1', status: 'RUNNING' }).kind, 'running');
        assert.equal(apply(running(), { type: 'final-read', runId: 'r2', status: 'FINISHED' }).kind, 'running');
    });

    it('records the unconfirmed flag and clears it on the next update; stop-requested marks the run', () => {
        const unconfirmed = apply(running(), { type: 'unconfirmed', runId: 'r1' });
        assert.equal(unconfirmed.kind === 'running' && unconfirmed.unconfirmed, true);
        const recovered = apply(unconfirmed, { type: 'update', update: { executionUUID: 'r1', status: 'RUNNING' } });
        assert.equal(recovered.kind === 'running' && recovered.unconfirmed, false);
        const stopped = apply(running(), { type: 'stop-requested' });
        assert.equal(stopped.kind === 'running' && stopped.stopRequested, true);
    });

    it('a failed stop offers Stop again', () => {
        const stopped = apply(running(), { type: 'stop-requested' });
        assert.equal(canRequestStop(stopped), false);
        const failed = apply(stopped, { type: 'stop-failed' });
        assert.equal(failed.kind === 'running' && failed.stopRequested, false);
        assert.equal(canRequestStop(failed), true);
    });

    it('Stop is not offered while starting, cancelling or after the end', () => {
        const starting = apply(idleRunState, { type: 'start-requested', targetNodeId: 'a', graphFingerprint: 'g' });
        assert.equal(canRequestStop(starting), false);
        const cancelling = apply(running(), { type: 'update', update: { executionUUID: 'r1', status: 'CANCELLING' } });
        assert.equal(canRequestStop(cancelling), false);
        assert.equal(canRequestStop(endedState()), false);
    });

    it('unlock releases the editor with a non-final status and ignores a later non-final update', () => {
        const unlocked = apply(running(), { type: 'unconfirmed', runId: 'r1' }, { type: 'unlock' });
        assert.equal(unlocked.kind, 'ended');
        assert.equal(isRunLocked(unlocked), false);
        assert.equal(unlocked.kind === 'ended' && isTerminalStatus(unlocked.status), false);
        assert.equal(apply(unlocked, { type: 'update', update: { executionUUID: 'r1', status: 'RUNNING' } }), unlocked);
    });

    it('keeps the end state across any number of non-run events (edits are not events)', () => {
        const finished = endedState();
        assert.equal(apply(finished, { type: 'unconfirmed', runId: 'r1' }, { type: 'stop-requested' }), finished);
    });
});

describe('reduceRunState reset', () => {
    it('adds only the given ids to the cleared set after the run ended', () => {
        const state = apply(endedState(), { type: 'reset', nodeIds: ['a'] }, { type: 'reset', nodeIds: ['b'] });
        assert.deepEqual(state.kind === 'ended' && [...state.clearedNodeIds].sort(), ['a', 'b']);
    });

    it('is refused while locked and when idle', () => {
        const state = running();
        assert.equal(reduceRunState(state, { type: 'reset', nodeIds: ['a'] }), state);
        assert.equal(reduceRunState(idleRunState, { type: 'reset', nodeIds: ['a'] }), idleRunState);
    });

    it('a new run starts with nothing cleared', () => {
        const reset = apply(endedState(), { type: 'reset', nodeIds: ['a'] });
        const next = apply(reset, start, { type: 'started', runId: 'r2' }, { type: 'update', update: { executionUUID: 'r2', status: 'FINISHED' } });
        assert.equal(next.kind === 'ended' && next.clearedNodeIds.size, 0);
    });
});
