/**
 * One start of a run at a time.
 *
 * Preparing a run (refreshing the node definitions, deciding what may start) takes a moment during which the Run
 * button and every node's Play button are still clickable. Without a shared guard a second click, or a Play during a
 * Run's preparation, would start another run on top of the first. The guard is shared by everything that can start a
 * run in one editor, so exactly one start is in progress at any time, and it is always handed back, however the start
 * ends.
 */

/** Gives the guard back. Calling it more than once is harmless. */
export type StartRelease = () => void;

export interface StartGuard {
    /** The release function when nothing else is starting, `undefined` when another start is in progress. */
    tryAcquire(): StartRelease | undefined;
    /** Whether a start is in progress. */
    readonly busy: boolean;
}

export function createStartGuard(): StartGuard {
    let holder: symbol | undefined;
    return {
        tryAcquire() {
            if (holder !== undefined) {
                return undefined;
            }
            const token = Symbol('start');
            holder = token;
            // Only the holder that took the guard can give it back: a stale release must not free a later holder.
            return () => {
                if (holder === token) {
                    holder = undefined;
                }
            };
        },
        get busy() {
            return holder !== undefined;
        },
    };
}

export type ExclusiveOutcome<T> = { ran: false } | { ran: true; value: T };

/**
 * Runs `task` while holding the guard and hands the guard back when it settles, whether it returned or threw. When
 * another start is in progress the task is not run at all.
 */
export async function runExclusive<T>(guard: StartGuard, task: () => Promise<T>): Promise<ExclusiveOutcome<T>> {
    const release = guard.tryAcquire();
    if (release === undefined) {
        return { ran: false };
    }
    try {
        return { ran: true, value: await task() };
    } finally {
        release();
    }
}
