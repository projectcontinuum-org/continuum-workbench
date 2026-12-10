/**
 * What the editor knows about its current or last partial run, and how updates change it.
 *
 * Only the run itself moves this state: editing, moving or selecting nodes never does, so the statuses of the last run
 * stay on the canvas until the next Play, a Reset of that node, or until the editor is closed. While a run is starting
 * or running the editor is locked. A run ends only on a final status (see isTerminalStatus); once ended, a late
 * non-final update for it is ignored.
 */

import { isTerminalStatus } from './AwaitFinalStatus';
import type { NodeOutputs } from './PartialRunCache';
import { edgeWithoutRunFields, withoutRunFieldsOf } from './NodeRunData';

/** The slice of a workflow snapshot the editor reads: nodes and edges carrying the run's statuses in `data`. */
export interface RunSnapshot {
    nodes: ReadonlyArray<{ id: string; data?: Record<string, any> | null }>;
    edges: ReadonlyArray<{ id?: string; data?: Record<string, any> | null }>;
}

export type RunOutputs = Readonly<Record<string, NodeOutputs>>;

/** A live update of a run as published for it (a subset of the job update). */
export interface RunUpdate {
    executionUUID: string;
    status: string;
    workflow?: RunSnapshot;
    nodeToOutputsMap?: RunOutputs;
}

export interface RunProgress {
    runId: string;
    status: string;
    snapshot?: RunSnapshot;
    outputs: RunOutputs;
}

export interface EndedRun extends RunProgress {
    kind: 'ended';
    targetNodeId: string;
    graphFingerprint: string;
    /** Nodes whose result the user reset; their status and outputs are no longer shown. */
    clearedNodeIds: ReadonlySet<string>;
}

export interface RunningRun extends RunProgress {
    kind: 'running';
    targetNodeId: string;
    graphFingerprint: string;
    /** Stop was requested; the platform's own status (CANCELLING) is what offers Terminate. */
    stopRequested: boolean;
    /** The final status could not be confirmed (no update, and the status read timed out). */
    unconfirmed: boolean;
}

export type EditorRunState =
    | { kind: 'idle' }
    | { kind: 'starting'; targetNodeId: string; graphFingerprint: string; previous?: EndedRun }
    | RunningRun
    | EndedRun;

export type EditorRunEvent =
    | { type: 'start-requested'; targetNodeId: string; graphFingerprint: string }
    | { type: 'start-failed'; message: string }
    | { type: 'started'; runId: string }
    | { type: 'update'; update: RunUpdate }
    | { type: 'final-read'; runId: string; status: string; snapshot?: RunSnapshot; outputs?: RunOutputs }
    | { type: 'unconfirmed'; runId: string }
    | { type: 'stop-requested' }
    /** The stop request did not reach the platform; Stop is offered again. */
    | { type: 'stop-failed' }
    /** The user gave up waiting for a final status: the editor is released, the run itself is left alone. */
    | { type: 'unlock' }
    /** `edgeIds` are the edges whose source was reset; their run status is removed from the snapshot too. */
    | { type: 'reset'; nodeIds: ReadonlyArray<string>; edgeIds?: ReadonlyArray<string> };

/** Status shown for a run the user unlocked without a final status; it is never a final status, so nothing is cached. */
export const UNKNOWN_RUN_STATUS = 'UNKNOWN';

/** Stop is offered only while the run exists on the platform and no stop is under way. */
export function canRequestStop(state: EditorRunState): boolean {
    return state.kind === 'running' && !state.stopRequested
        && state.status !== 'CANCELLING' && state.status !== 'TERMINATING';
}

export const idleRunState: EditorRunState = { kind: 'idle' };

/** True while a Play run owns the editor (it is being started or is still running). */
export function isRunLocked(state: EditorRunState): boolean {
    return state.kind === 'starting' || state.kind === 'running';
}

/** The run whose statuses the canvas shows: the current one, or the last one while a new run is being started. */
export function visibleRun(state: EditorRunState): RunningRun | EndedRun | undefined {
    if (state.kind === 'starting') {
        return state.previous;
    }
    return state.kind === 'running' || state.kind === 'ended' ? state : undefined;
}

function ended(running: RunningRun, status: string, snapshot: RunSnapshot | undefined, outputs: RunOutputs | undefined): EndedRun {
    return {
        kind: 'ended',
        runId: running.runId,
        status,
        snapshot: snapshot ?? running.snapshot,
        outputs: outputs ?? running.outputs,
        targetNodeId: running.targetNodeId,
        graphFingerprint: running.graphFingerprint,
        clearedNodeIds: new Set(),
    };
}

/**
 * A reset node keeps nothing of the run: its run fields (status, progress, loop counters) are removed from the
 * snapshot, as is the run status of the edges that leave it and its outputs dropped, so no reader of the ended run can show it, whether or not it checks the cleared set.
 */
function resetNodes(state: EndedRun, nodeIds: ReadonlyArray<string>, edgeIds: ReadonlyArray<string>): EndedRun {
    const reset = new Set(nodeIds);
    const resetEdges = new Set(edgeIds);
    const outputs = Object.fromEntries(Object.entries(state.outputs).filter(([id]) => !reset.has(id)));
    const snapshot = state.snapshot
        ? {
            nodes: withoutRunFieldsOf(state.snapshot.nodes, reset),
            edges: state.snapshot.edges.map((edge) => (edge.id !== undefined && resetEdges.has(edge.id) ? edgeWithoutRunFields(edge, true) : edge)),
        }
        : undefined;
    return { ...state, snapshot, outputs, clearedNodeIds: new Set([...state.clearedNodeIds, ...nodeIds]) };
}

export function reduceRunState(state: EditorRunState, event: EditorRunEvent): EditorRunState {
    switch (event.type) {
        case 'start-requested':
            if (isRunLocked(state)) {
                return state;
            }
            return {
                kind: 'starting',
                targetNodeId: event.targetNodeId,
                graphFingerprint: event.graphFingerprint,
                previous: state.kind === 'ended' ? state : undefined,
            };
        case 'start-failed':
            return state.kind === 'starting' ? (state.previous ?? idleRunState) : state;
        case 'started':
            return state.kind === 'starting'
                ? {
                    kind: 'running',
                    runId: event.runId,
                    status: 'PENDING',
                    outputs: {},
                    targetNodeId: state.targetNodeId,
                    graphFingerprint: state.graphFingerprint,
                    stopRequested: false,
                    unconfirmed: false,
                }
                : state;
        case 'update': {
            if (state.kind !== 'running' || state.runId !== event.update.executionUUID) {
                return state;
            }
            const { update } = event;
            if (isTerminalStatus(update.status)) {
                return ended(state, update.status, update.workflow, update.nodeToOutputsMap);
            }
            return {
                ...state,
                status: update.status,
                snapshot: update.workflow ?? state.snapshot,
                outputs: update.nodeToOutputsMap ?? state.outputs,
                unconfirmed: false,
            };
        }
        case 'final-read':
            if (state.kind !== 'running' || state.runId !== event.runId || !isTerminalStatus(event.status)) {
                return state;
            }
            return ended(state, event.status, event.snapshot, event.outputs);
        case 'unconfirmed':
            return state.kind === 'running' && state.runId === event.runId ? { ...state, unconfirmed: true } : state;
        case 'stop-requested':
            return state.kind === 'running' ? { ...state, stopRequested: true } : state;
        case 'stop-failed':
            return state.kind === 'running' ? { ...state, stopRequested: false } : state;
        case 'unlock':
            return state.kind === 'running' ? ended(state, UNKNOWN_RUN_STATUS, undefined, undefined) : state;
        case 'reset':
            return state.kind === 'ended' ? resetNodes(state, event.nodeIds, event.edgeIds ?? []) : state;
    }
}
