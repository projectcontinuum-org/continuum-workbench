import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awaitFinalStatus, isReadbackSettled, isTerminalStatus, ReadbackContext, readbackOutcome } from './AwaitFinalStatus';

/** The most pauses a poll may make in a spec: a poll that fails to end rejects instead of hanging the runner. */
const PAUSE_CEILING = 100;

/** A reader that returns the scripted outcomes in order (the last one repeats); an Error is thrown. */
function script(outcomes: Array<string | undefined | Error>) {
    let reads = 0;
    return {
        get reads() { return reads; },
        readStatus: async () => {
            const outcome = outcomes[Math.min(reads, outcomes.length - 1)];
            reads++;
            if (outcome instanceof Error) throw outcome;
            return outcome;
        },
    };
}

/** A fake clock: records the requested pauses and never waits; rejects once a poll pauses implausibly often. */
function fakeSleep() {
    const pauses: number[] = [];
    return {
        pauses,
        sleep: async (ms: number) => {
            if (pauses.length >= PAUSE_CEILING) throw new Error(`the poll did not end after ${PAUSE_CEILING} pauses`);
            pauses.push(ms);
        },
    };
}

test('only the four end states count as final', () => {
    for (const s of ['FINISHED', 'FAILED', 'CANCELLED', 'TERMINATED']) assert.equal(isTerminalStatus(s), true, s);
    for (const s of ['RUNNING', 'PRE_PROCESSING', '', undefined]) assert.equal(isTerminalStatus(s), false, String(s));
});

test('a first read that is already final returns at once without sleeping', async () => {
    const reader = script(['TERMINATED']);
    const clock = fakeSleep();
    const result = await awaitFinalStatus({ ...reader, intervalMs: 2000, timeoutMs: 30000, sleep: clock.sleep });
    assert.equal(result, 'TERMINATED');
    assert.equal(reader.reads, 1);
    assert.deepEqual(clock.pauses, []);
});

test('the status becomes final after a few reads and the platform value is returned as is', async () => {
    const reader = script(['RUNNING', 'RUNNING', 'FINISHED']);
    const clock = fakeSleep();
    const result = await awaitFinalStatus({ ...reader, intervalMs: 2000, timeoutMs: 30000, sleep: clock.sleep });
    assert.equal(result, 'FINISHED');
    assert.equal(reader.reads, 3);
    assert.deepEqual(clock.pauses, [2000, 2000]);
});

test('on timeout the last non-final status is returned, never an invented final one', async () => {
    const reader = script(['RUNNING']);
    const clock = fakeSleep();
    const result = await awaitFinalStatus({ ...reader, intervalMs: 2000, timeoutMs: 5000, sleep: clock.sleep });
    assert.equal(result, 'RUNNING');
    assert.deepEqual(clock.pauses, [2000, 2000, 1000]);
    assert.equal(reader.reads, 4);
});

test('a read that throws is reported and does not abort the poll', async () => {
    const reader = script([new Error('503'), 'RUNNING', new Error('timeout'), 'TERMINATED']);
    const clock = fakeSleep();
    const errors: unknown[] = [];
    const result = await awaitFinalStatus({
        ...reader, intervalMs: 1000, timeoutMs: 30000, sleep: clock.sleep, onError: e => errors.push(e),
    });
    assert.equal(result, 'TERMINATED');
    assert.equal(errors.length, 2);
});

test('when every read throws the result is undefined and nothing is thrown', async () => {
    const reader = script([new Error('down')]);
    const clock = fakeSleep();
    const result = await awaitFinalStatus({ ...reader, intervalMs: 1000, timeoutMs: 3000, sleep: clock.sleep });
    assert.equal(result, undefined);
});

test('shouldStop ends the poll before the next read', async () => {
    const reader = script(['RUNNING']);
    const clock = fakeSleep();
    let stop = false;
    const result = await awaitFinalStatus({
        ...reader, intervalMs: 1000, timeoutMs: 30000,
        sleep: async ms => { await clock.sleep(ms); stop = true; },
        shouldStop: () => stop,
    });
    assert.equal(result, 'RUNNING');
    assert.equal(reader.reads, 1);
});

test('shouldStop already true reads nothing', async () => {
    const reader = script(['TERMINATED']);
    const clock = fakeSleep();
    const result = await awaitFinalStatus({ ...reader, intervalMs: 1000, timeoutMs: 30000, sleep: clock.sleep, shouldStop: () => true });
    assert.equal(result, undefined);
    assert.equal(reader.reads, 0);
});

test('a custom isFinal decides what ends the poll', async () => {
    const reader = script(['A', 'B']);
    const clock = fakeSleep();
    const result = await awaitFinalStatus({ ...reader, isFinal: s => s === 'B', intervalMs: 1, timeoutMs: 10, sleep: clock.sleep });
    assert.equal(result, 'B');
});

/** A read-back started with token 3, the viewer open, showing a running run. */
const open: ReadbackContext = { token: 3, currentToken: 3, mounted: true, liveStatus: 'RUNNING' };

test('a read-back is not settled while it is the newest, the viewer is open and the run shows no final status', () => {
    assert.equal(isReadbackSettled(open), false);
    assert.equal(isReadbackSettled({ ...open, liveStatus: undefined }), false);
});

test('a read-back is settled when a newer one replaced it, the viewer closed, or a live update was final', () => {
    assert.equal(isReadbackSettled({ ...open, currentToken: 4 }), true);
    assert.equal(isReadbackSettled({ ...open, mounted: false }), true);
    for (const liveStatus of ['FINISHED', 'FAILED', 'CANCELLED', 'TERMINATED']) {
        assert.equal(isReadbackSettled({ ...open, liveStatus }), true, liveStatus);
    }
});

test('a final recorded status is applied when nothing settled the read-back', () => {
    for (const recorded of ['FINISHED', 'FAILED', 'CANCELLED', 'TERMINATED']) {
        assert.equal(readbackOutcome(open, recorded), 'apply', recorded);
    }
});

test('a settled read-back is abandoned without a message, even with a final recorded status', () => {
    assert.equal(readbackOutcome({ ...open, currentToken: 4 }, 'TERMINATED'), 'abandon');
    assert.equal(readbackOutcome({ ...open, mounted: false }, 'TERMINATED'), 'abandon');
    assert.equal(readbackOutcome({ ...open, liveStatus: 'TERMINATED' }, 'TERMINATED'), 'abandon');
    assert.equal(readbackOutcome({ ...open, liveStatus: 'TERMINATED' }, undefined), 'abandon');
    assert.equal(readbackOutcome({ ...open, currentToken: 4 }, undefined), 'abandon');
});

test('an unsettled read-back that read no final status is reported as unreported', () => {
    assert.equal(readbackOutcome(open, undefined), 'unreported');
    assert.equal(readbackOutcome(open, 'RUNNING'), 'unreported');
});
