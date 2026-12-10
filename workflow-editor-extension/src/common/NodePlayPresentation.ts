/**
 * What a node's run controls say and when they are offered: the Play tooltip, the output preview source and the Reset
 * rule, all derived from the editor's run state.
 */

import { visibleRun, isRunLocked, type EditorRunState, type RunOutputs, type RunSnapshot } from './EditorRunState';

export const LOCKED_PLAY_TOOLTIP = 'Editor is locked while a run is active';

export function playTooltip(input: { isLoop: boolean; isLoopMember: boolean; isLocked: boolean }): string {
    if (input.isLocked) {
        return LOCKED_PLAY_TOOLTIP;
    }
    if (input.isLoopMember) {
        return 'Run the whole loop (this node is inside a loop)';
    }
    return input.isLoop ? 'Run this loop' : 'Run up to this node';
}

/** Overlay statuses after which a node has a result of this run that Reset can clear. */
const RESETTABLE_STATUSES: ReadonlySet<string> = new Set(['SUCCESS', 'WARNING', 'FAILED']);

function isCleared(state: EditorRunState, nodeId: string): boolean {
    const run = visibleRun(state);
    return run?.kind === 'ended' && run.clearedNodeIds.has(nodeId);
}

/** The status the run reported for a node, unless the user reset it. */
export function nodeRunStatus(nodeId: string, state: EditorRunState): string | undefined {
    const run = visibleRun(state);
    if (!run || isCleared(state, nodeId)) {
        return undefined;
    }
    return run.snapshot?.nodes.find((node) => node.id === nodeId)?.data?.status;
}

/** Reset is offered for a node that executed in the last run, once the run is over and the editor is unlocked. */
export function canReset(nodeId: string, state: EditorRunState): boolean {
    if (state.kind !== 'ended' || isRunLocked(state)) {
        return false;
    }
    const status = nodeRunStatus(nodeId, state);
    return status !== undefined && RESETTABLE_STATUSES.has(status);
}

/** Whether the last run holds outputs for the node (executed or reused) that were not reset. */
export function nodeHasOutputs(nodeId: string, state: EditorRunState): boolean {
    const run = visibleRun(state);
    if (!run || isCleared(state, nodeId)) {
        return false;
    }
    return Object.keys(run.outputs[nodeId] ?? {}).length > 0;
}

export interface PreviewSource {
    workflowId: string;
    snapshot: RunSnapshot;
    nodeToOutputsMap: RunOutputs;
    /** Run to read a node's outputs from when it is not the previewed run's own (a result kept from an earlier run). */
    workflowIdByNode?: Readonly<Record<string, string>>;
}

/** What the output viewer needs to show the last run's outputs; undefined until a run has a snapshot. */
export function previewSource(state: EditorRunState, outputRunIds: Readonly<Record<string, string>> = {}): PreviewSource | undefined {
    const run = visibleRun(state);
    if (!run?.snapshot) {
        return undefined;
    }
    const cleared = run.kind === 'ended' ? run.clearedNodeIds : new Set<string>();
    const nodeToOutputsMap = Object.fromEntries(Object.entries(run.outputs).filter(([nodeId]) => !cleared.has(nodeId)));
    return { workflowId: run.runId, snapshot: run.snapshot, nodeToOutputsMap, workflowIdByNode: outputRunIds };
}

/**
 * Whether every declared input port of the node has an incoming edge. A port definition has no "optional" flag and the
 * platform skips a node with an unconnected input, so every declared port counts as required; a node without inputs
 * (a source node) is always ready. Play is offered only when this holds.
 */
export function allInputsConnected(
    nodeId: string,
    nodes: ReadonlyArray<{ id: string; data?: { inputs?: Record<string, unknown> | null } | null }>,
    edges: ReadonlyArray<{ target: string; targetHandle?: string | null }>,
): boolean {
    const ports = Object.keys(nodes.find((node) => node.id === nodeId)?.data?.inputs ?? {});
    return ports.every((port) => edges.some((edge) => edge.target === nodeId && edge.targetHandle === port));
}
