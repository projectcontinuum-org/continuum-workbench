/** The statuses after which a run can no longer change: the platform keeps the first one it records. */
export const TERMINAL_STATUSES: ReadonlySet<string> = new Set(['FINISHED', 'FAILED', 'CANCELLED', 'TERMINATED']);

export function isTerminalStatus(status: string | undefined): boolean {
    return !!status && TERMINAL_STATUSES.has(status);
}

/** What a read-back of the run record needs to know about the viewer to decide whether its result still matters. */
export interface ReadbackContext {
    /** The token this read-back was started with. */
    token: number;
    /** The token of the newest read-back; differs from `token` once a newer read-back has replaced this one. */
    currentToken: number;
    /** False once the viewer was closed. */
    mounted: boolean;
    /** The status the viewer shows now (from live updates). */
    liveStatus: string | undefined;
}

/**
 * True when a read-back has nothing left to do: a newer read-back replaced it, the viewer was closed, or a live update
 * already delivered a final status (a live update is newer than any record read, so it wins).
 */
export function isReadbackSettled(context: ReadbackContext): boolean {
    return context.token !== context.currentToken || !context.mounted || isTerminalStatus(context.liveStatus);
}

/**
 * What to do with the result of a read-back:
 * - `apply`: show the recorded status (nothing superseded it and it is final);
 * - `abandon`: drop it silently (superseded, closed, or a live update settled it);
 * - `unreported`: nothing settled it, but no final status was read (all reads failed or time ran out), so the user
 *   should be told the viewer could not confirm the final status.
 */
export type ReadbackOutcome = 'apply' | 'abandon' | 'unreported';

export function readbackOutcome(context: ReadbackContext, recorded: string | undefined): ReadbackOutcome {
    if (isReadbackSettled(context)) {
        return 'abandon';
    }
    return isTerminalStatus(recorded) ? 'apply' : 'unreported';
}

export interface AwaitFinalStatusOptions {
    /** Reads the run's current status from the platform (the run record). May throw; a throw is not fatal. */
    readStatus: () => Promise<string | undefined>;
    /** True for a status that will not change any more. Defaults to {@link isTerminalStatus}. */
    isFinal?: (status: string | undefined) => boolean;
    /** Pause between two reads. */
    intervalMs: number;
    /** Total time to keep reading before giving up. */
    timeoutMs: number;
    /** Waits for the given time; injected so that callers and specs control the clock. */
    sleep: (ms: number) => Promise<void>;
    /** Checked before every read; true ends the poll (the viewer was closed, or a live update already settled it). */
    shouldStop?: () => boolean;
    /** Called with every read error (the poll keeps going). */
    onError?: (error: unknown) => void;
}

/**
 * Reads a run's status until it is final, for a run that may never publish a last live update (a stuck run the
 * platform terminated from outside). The status shown afterwards is whatever the platform recorded, which can differ
 * from what the user asked for (a run may end on its own first), so the caller must not assume one.
 *
 * Returns the last status read: a final one, or - when the time ran out or the poll was stopped - the last non-final
 * one, or `undefined` if no read ever succeeded. Never throws.
 */
export async function awaitFinalStatus(options: AwaitFinalStatusOptions): Promise<string | undefined> {
    const { readStatus, intervalMs, timeoutMs, sleep, shouldStop, onError } = options;
    const isFinal = options.isFinal ?? isTerminalStatus;
    let last: string | undefined;
    let waited = 0;
    while (!shouldStop?.()) {
        try {
            last = await readStatus();
            if (isFinal(last)) {
                return last;
            }
        } catch (error) {
            onError?.(error);
        }
        if (waited >= timeoutMs) {
            return last;
        }
        const pause = Math.min(intervalMs, timeoutMs - waited);
        await sleep(pause);
        waited += pause;
    }
    return last;
}
