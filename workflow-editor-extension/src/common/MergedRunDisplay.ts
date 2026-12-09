/**
 * What the canvas shows: the last run's statuses together with every node whose result the editor still holds.
 *
 * A node that took part in the latest run shows that run's live status. A node that did not (it is "not requested"
 * in the run, or there was no run yet) but still has a reusable cache entry for the current definition keeps showing
 * the status of its result, offers Reset and can be previewed, so the canvas shows exactly what the next Play reuses.
 *
 * While a Play is active nothing is shown for a node that the Play executes again or that lies below one that does:
 * its old result is about to become invalid, and no node may show a result while a node before it runs again. Results
 * that the run reuses, and results on branches the run does not touch, stay. The merged view never shows a result on
 * top of an ancestor without one, at any moment.
 */

import { visibleRun, type EditorRunState, type EndedRun, type RunningRun, type RunOutputs, type RunSnapshot } from './EditorRunState';
import { nodeFingerprints, type FingerprintGraph } from './NodeFingerprint';
import { missingRunData } from './NodeRunData';
import { executionImpact } from './PartialRunScope';
import { isUsablePort, type CacheEntry, type PartialRunCache } from './PartialRunCache';
import { nodesWithResultlessAncestor } from './RunResultInvariant';

export interface MergedRunDisplay {
    /** The run state to lay over the canvas and to answer Reset / preview questions with. */
    state: EditorRunState;
    /** For nodes that come from the cache: the run to read their outputs from. */
    outputRunIds: Readonly<Record<string, string>>;
}

const NOT_IN_RUN = new Set<string | undefined>([undefined, 'NOT_REQUESTED']);

function liveStatus(run: RunningRun | EndedRun | undefined, nodeId: string): string | undefined {
    return run?.snapshot?.nodes.find((node) => node.id === nodeId)?.data?.status;
}

/** Nodes that show nothing while the Play in `state` runs; empty when no Play is active. */
function hiddenWhileRunning(state: EditorRunState, reused: ReadonlySet<string>, graph: FingerprintGraph): { hidden: Set<string>; clearStale: boolean } {
    if (state.kind !== 'starting' && state.kind !== 'running') {
        return { hidden: new Set(), clearStale: false };
    }
    const { executing, downstream } = executionImpact(state.targetNodeId, reused, graph);
    // A live run reports its own statuses for what it executes; before it has started, the old ones are still shown.
    return { hidden: state.kind === 'starting' ? new Set([...executing, ...downstream]) : downstream, clearStale: state.kind === 'starting' };
}

/** Which cached nodes to show: valid, readable, not in the latest run, not hidden, and with every ancestor showing a result. */
function nodesToMerge(
    run: RunningRun | EndedRun | undefined,
    cache: PartialRunCache,
    graph: FingerprintGraph,
    hidden: ReadonlySet<string>,
): Map<string, { entry: CacheEntry; runId: string }> {
    const fingerprints = nodeFingerprints(graph);
    const cleared = run?.kind === 'ended' ? run.clearedNodeIds : new Set<string>();
    const merged = new Map<string, { entry: CacheEntry; runId: string }>();
    cache.entries.forEach((entry, nodeId) => {
        const runId = entry.runId ?? (run?.runId || undefined);
        if (entry.fingerprint === fingerprints.get(nodeId) && runId !== undefined
            && NOT_IN_RUN.has(liveStatus(run, nodeId)) && !cleared.has(nodeId) && !hidden.has(nodeId)) {
            merged.set(nodeId, { entry, runId });
        }
    });
    const shows = (nodeId: string): boolean => {
        if (merged.has(nodeId)) return true;
        if (hidden.has(nodeId) && run?.kind !== 'running') return false;
        const status = liveStatus(run, nodeId);
        return status === 'SUCCESS' || status === 'WARNING' || status === 'FAILED'
            || Object.keys(run?.outputs[nodeId] ?? {}).length > 0;
    };
    for (let changed = true; changed;) {
        changed = false;
        for (const nodeId of nodesWithResultlessAncestor(graph, shows)) {
            changed = merged.delete(nodeId) || changed;
        }
    }
    return merged;
}

function mergedSnapshot(
    base: RunSnapshot | undefined,
    merged: Map<string, { entry: CacheEntry }>,
    graph: FingerprintGraph,
    cache: ReadonlyMap<string, CacheEntry>,
    reused: ReadonlySet<string>,
): RunSnapshot {
    const fingerprints = nodeFingerprints(graph);
    const dataOf = (nodeId: string): Record<string, unknown> => {
        const found = merged.get(nodeId);
        return found ? { status: found.entry.status, ...(found.entry.runData ?? {}) } : {};
    };
    const runDataOf = (nodeId: string, data: Record<string, any> | null | undefined): Record<string, unknown> => {
        const entry = cache.get(nodeId);
        const kept = entry && reused.has(nodeId) && entry.fingerprint === fingerprints.get(nodeId) ? entry.runData : undefined;
        return missingRunData(data, kept);
    };
    const nodes = base
        ? base.nodes.map((node) => (merged.has(node.id)
            ? { ...node, data: { ...node.data, ...dataOf(node.id) } }
            : { ...node, data: { ...node.data, ...runDataOf(node.id, node.data) } }))
        : graph.nodes.map((node) => ({ id: node.id, data: dataOf(node.id) }));
    const known = new Set(nodes.map((node) => node.id));
    graph.nodes.forEach((node) => {
        if (!known.has(node.id) && merged.has(node.id)) nodes.push({ id: node.id, data: dataOf(node.id) });
    });
    const edges = [...(base?.edges ?? [])];
    for (const edge of graph.edges) {
        const source = merged.get(edge.source);
        if (edge.id === undefined || !source) continue;
        const status = isUsablePort(source.entry.outputs[edge.sourceHandle ?? '']) ? 'DELIVERED' : 'BROKEN';
        const at = edges.findIndex((known) => known.id === edge.id);
        if (at >= 0 && !NOT_IN_RUN.has(edges[at].data?.status)) continue;
        const next = { id: edge.id, data: { ...(at >= 0 ? edges[at].data : {}), status } };
        if (at >= 0) edges[at] = next; else edges.push(next);
    }
    return { nodes, edges };
}

/**
 * `reusedNodeIds` are the nodes the active Play was sent with (reused, not executed); only read while a Play is active.
 */
export function mergeRunDisplay(
    state: EditorRunState,
    cache: PartialRunCache,
    graph: FingerprintGraph,
    reusedNodeIds: ReadonlySet<string> = new Set(),
): MergedRunDisplay {
    const run = visibleRun(state);
    const { hidden, clearStale } = hiddenWhileRunning(state, reusedNodeIds, graph);
    const merged = nodesToMerge(run, cache, graph, hidden);
    const staleHidden = clearStale && run !== undefined && [...hidden].some((id) => !NOT_IN_RUN.has(liveStatus(run, id)));
    if (merged.size === 0 && !staleHidden && (reusedNodeIds.size === 0 || run?.snapshot === undefined)) {
        return { state, outputRunIds: {} };
    }
    const outputs: Record<string, RunOutputs[string]> = { ...(run?.outputs ?? {}) };
    const outputRunIds: Record<string, string> = {};
    merged.forEach(({ entry, runId }, nodeId) => {
        outputs[nodeId] = entry.outputs;
        outputRunIds[nodeId] = runId;
    });
    const snapshot = mergedSnapshot(run?.snapshot, merged, graph, cache.entries, reusedNodeIds);
    const previous = state.kind === 'starting' ? state.previous : undefined;
    const clearedNodeIds = new Set([...(run?.kind === 'ended' ? run.clearedNodeIds : []), ...(clearStale ? hidden : [])]);
    clearedNodeIds.forEach((id) => delete outputs[id]);
    if (state.kind === 'running') {
        return { state: { ...state, snapshot, outputs }, outputRunIds };
    }
    const shown: EndedRun = previous
        ? { ...previous, snapshot, outputs, clearedNodeIds }
        : { kind: 'ended', runId: '', status: 'SUCCESS', targetNodeId: '', graphFingerprint: '', snapshot, outputs, clearedNodeIds };
    return { state: state.kind === 'starting' ? { ...state, previous: shown } : state.kind === 'ended' ? { ...state, snapshot, outputs, clearedNodeIds } : shown, outputRunIds };
}
