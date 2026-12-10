import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createStartGuard, runExclusive } from './StartGuard';

describe('createStartGuard', () => {
    it('refuses a second start while one is in progress and allows one again after it ends', () => {
        const guard = createStartGuard();
        const first = guard.tryAcquire();
        assert.notEqual(first, undefined);
        assert.equal(guard.busy, true);
        assert.equal(guard.tryAcquire(), undefined);
        first!();
        assert.equal(guard.busy, false);
        assert.notEqual(guard.tryAcquire(), undefined);
    });

    it('a release called twice does not free a later start', () => {
        const guard = createStartGuard();
        const first = guard.tryAcquire()!;
        first();
        const second = guard.tryAcquire()!;
        first();
        assert.equal(guard.busy, true);
        assert.equal(guard.tryAcquire(), undefined);
        second();
        assert.equal(guard.busy, false);
    });

    it('two guards are independent (one per editor)', () => {
        const a = createStartGuard();
        const b = createStartGuard();
        a.tryAcquire();
        assert.notEqual(b.tryAcquire(), undefined);
    });
});

describe('runExclusive', () => {
    it('runs the task, returns its value and hands the guard back', async () => {
        const guard = createStartGuard();
        const outcome = await runExclusive(guard, async () => 42);
        assert.deepEqual(outcome, { ran: true, value: 42 });
        assert.equal(guard.busy, false);
    });

    it('does not run a second task while the first is still preparing, and runs one after it ended', async () => {
        const guard = createStartGuard();
        let finishFirst: () => void = () => {};
        let secondRan = false;
        const first = runExclusive(guard, () => new Promise<void>((resolve) => { finishFirst = resolve; }));
        const second = await runExclusive(guard, async () => { secondRan = true; });
        assert.deepEqual(second, { ran: false });
        assert.equal(secondRan, false);
        finishFirst();
        await first;
        assert.equal(guard.busy, false);
        assert.deepEqual(await runExclusive(guard, async () => 'again'), { ran: true, value: 'again' });
    });

    it('hands the guard back when the task throws, so a failed preparation never leaves the editor stuck', async () => {
        const guard = createStartGuard();
        await assert.rejects(runExclusive(guard, async () => { throw new Error('lookup exploded'); }), /lookup exploded/);
        assert.equal(guard.busy, false);
        assert.notEqual(guard.tryAcquire(), undefined);
    });

    it('hands the guard back when the task throws synchronously before its first await', async () => {
        const guard = createStartGuard();
        await assert.rejects(runExclusive(guard, () => { throw new Error('sync'); }), /sync/);
        assert.equal(guard.busy, false);
    });
});
