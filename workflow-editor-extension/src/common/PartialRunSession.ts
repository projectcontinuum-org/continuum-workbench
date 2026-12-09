/**
 * Starts one partial run and follows it to a final status, reporting everything through one callback.
 *
 * The session has no knowledge of HTTP, MQTT or timers: the services and the clock are passed in as small interfaces,
 * so the same code runs in the editor and in plain unit tests. A live update can be lost (it is published before the
 * subscription exists, the connection drops, or the platform ends a stuck run from outside), so three things lead to a
 * read of the stored run: one read right after the start, the closing of the live connection, and a quiet period
 * without any update. The first final status, live or read, wins and stops everything else.
 *
 * Leaving the editor must not stop the run: `dispose` only stops following it and never cancels.
 */

import { awaitFinalStatus, isTerminalStatus } from './AwaitFinalStatus';
import type { EditorRunEvent, RunOutputs, RunSnapshot, RunUpdate } from './EditorRunState';
import type { NodeToOutputsMap } from './PartialRunCache';

/** No update for this long while the run is not final: read the stored run. */
export const QUIET_PERIOD_MS = 30_000;
/** Pause between two reads of the stored run. */
export const POLL_INTERVAL_MS = 2_000;
/** How long to keep reading before saying the final status could not be confirmed. */
export const POLL_TIMEOUT_MS = 120_000;

export interface PartialRunRequest<W> {
    workflow: W;
    targetNodeId: string;
    nodeToOutputsMap: NodeToOutputsMap;
}

export interface StartedRun {
    workflowId: string;
    /** Messages the server attached to an accepted start; shown to the user as they are. */
    warnings: string[];
}

export interface RunStarter<W> {
    /** Rejects with an error whose message is safe to show the user when the server refuses the request. */
    startPartial(request: PartialRunRequest<W>): Promise<StartedRun>;
}

export interface RunWatchHandle {
    onmessage?: (message: { jobId: string; data: RunUpdate }) => void;
    onclose?: () => void;
    close(): void;
}

export interface RunWatcher {
    watch(runId: string): RunWatchHandle;
}

/** The stored run as the session needs it. */
export interface RunRecord {
    status?: string;
    workflowSnapshot?: RunSnapshot;
    nodeToOutputMap?: RunOutputs;
}

export interface RunReader {
    readRun(runId: string): Promise<RunRecord>;
}

export interface RunController {
    cancel(runId: string, reason?: string): Promise<void>;
    terminate(runId: string, reason?: string): Promise<void>;
}

export interface Clock {
    sleep(ms: number): Promise<void>;
    /** Calls `callback` once after `ms`; the returned function cancels it. */
    schedule(callback: () => void, ms: number): () => void;
}

export interface PartialRunSessionPorts<W> {
    starter: RunStarter<W>;
    watcher: RunWatcher;
    reader: RunReader;
    controller: RunController;
    clock: Clock;
    onEvent: (event: EditorRunEvent) => void;
}

export interface PartialRunSessionTimings {
    quietPeriodMs: number;
    pollIntervalMs: number;
    pollTimeoutMs: number;
}

export const DEFAULT_TIMINGS: PartialRunSessionTimings = {
    quietPeriodMs: QUIET_PERIOD_MS,
    pollIntervalMs: POLL_INTERVAL_MS,
    pollTimeoutMs: POLL_TIMEOUT_MS,
};

export class PartialRunSession<W> {
    private runId: string | undefined;
    private handle: RunWatchHandle | undefined;
    private cancelQuietTimer: (() => void) | undefined;
    private polling = false;
    private finished = false;
    private disposed = false;

    constructor(
        private readonly ports: PartialRunSessionPorts<W>,
        private readonly timings: PartialRunSessionTimings = DEFAULT_TIMINGS,
    ) {}

    /**
     * Asks the platform to start the run. On refusal emits `start-failed` with the reason and resolves to undefined;
     * otherwise emits `started`, begins following the run and resolves to what the server answered.
     */
    async start(request: PartialRunRequest<W>): Promise<StartedRun | undefined> {
        let started: StartedRun;
        try {
            started = await this.ports.starter.startPartial(request);
        } catch (error) {
            this.emit({ type: 'start-failed', message: error instanceof Error ? error.message : String(error) });
            return undefined;
        }
        // Closed or replaced while the request was in flight: follow nothing, so no connection is opened and leaked.
        if (this.disposed) {
            return started;
        }
        const runId = started.workflowId;
        this.runId = runId;
        this.emit({ type: 'started', runId });
        this.openWatcher(runId);
        this.armQuietTimer();
        void this.readOnce(runId);
        return started;
    }

    /** Asks the platform to cancel the run. Rejects with the platform's reason; the final status arrives as an update. */
    async stop(reason?: string): Promise<void> {
        await this.ports.controller.cancel(this.requireRunId(), reason);
    }

    /** Asks the platform to terminate the run (the follow-up to a cancel that does not finish). */
    async terminate(reason?: string): Promise<void> {
        await this.ports.controller.terminate(this.requireRunId(), reason);
    }

    /** Stops following the run (closes the live connection, ends reads and timers). The run itself is left alone. */
    dispose(): void {
        this.disposed = true;
        this.teardown();
    }

    private requireRunId(): string {
        if (this.runId === undefined) {
            throw new Error('The run has not started yet');
        }
        return this.runId;
    }

    private emit(event: EditorRunEvent): void {
        if (!this.disposed) {
            this.ports.onEvent(event);
        }
    }

    private openWatcher(runId: string): void {
        try {
            const handle = this.ports.watcher.watch(runId);
            handle.onmessage = (message) => this.onLiveUpdate(runId, message.data);
            handle.onclose = () => void this.pollUntilFinal(runId);
            this.handle = handle;
        } catch {
            // Without a live connection the stored run is the only source of updates.
            void this.pollUntilFinal(runId);
        }
    }

    private onLiveUpdate(runId: string, update: RunUpdate): void {
        if (this.finished || this.disposed || update.executionUUID !== runId) {
            return;
        }
        this.emit({ type: 'update', update });
        if (isTerminalStatus(update.status)) {
            this.finish();
        } else {
            this.armQuietTimer();
        }
    }

    private armQuietTimer(): void {
        this.cancelQuietTimer?.();
        const runId = this.runId;
        if (runId === undefined || this.finished || this.disposed) {
            return;
        }
        this.cancelQuietTimer = this.ports.clock.schedule(() => void this.pollUntilFinal(runId), this.timings.quietPeriodMs);
    }

    private async readOnce(runId: string): Promise<void> {
        try {
            const record = await this.ports.reader.readRun(runId);
            this.settleFromRecord(runId, record);
        } catch {
            // A failed first read is not fatal; the live connection, the close and the quiet period still apply.
        }
    }

    private settleFromRecord(runId: string, record: RunRecord): boolean {
        if (this.finished || this.disposed || !isTerminalStatus(record.status)) {
            return false;
        }
        this.emit({
            type: 'final-read',
            runId,
            status: record.status as string,
            snapshot: record.workflowSnapshot,
            outputs: record.nodeToOutputMap,
        });
        this.finish();
        return true;
    }

    private async pollUntilFinal(runId: string): Promise<void> {
        if (this.polling || this.finished || this.disposed) {
            return;
        }
        this.polling = true;
        let lastRecord: RunRecord | undefined;
        try {
            await awaitFinalStatus({
                readStatus: async () => {
                    lastRecord = await this.ports.reader.readRun(runId);
                    return lastRecord.status;
                },
                intervalMs: this.timings.pollIntervalMs,
                timeoutMs: this.timings.pollTimeoutMs,
                sleep: (ms) => this.ports.clock.sleep(ms),
                shouldStop: () => this.finished || this.disposed,
            });
        } finally {
            this.polling = false;
        }
        if (this.finished || this.disposed) {
            return;
        }
        if (!lastRecord || !this.settleFromRecord(runId, lastRecord)) {
            this.emit({ type: 'unconfirmed', runId });
            // Keep checking at the quiet-period pace: a final status that arrives late must still end the run.
            this.armQuietTimer();
        }
    }

    private finish(): void {
        this.finished = true;
        this.teardown();
    }

    private teardown(): void {
        this.cancelQuietTimer?.();
        this.cancelQuietTimer = undefined;
        const handle = this.handle;
        this.handle = undefined;
        if (handle) {
            handle.onmessage = undefined;
            handle.onclose = undefined;
            handle.close();
        }
    }
}
