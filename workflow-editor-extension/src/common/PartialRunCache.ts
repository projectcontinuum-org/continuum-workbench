/**
 * Results of earlier partial runs that this open editor may hand to the next one, so the nodes in front of the target
 * need not run again.
 *
 * Nothing here is checked when a result is stored; every entry carries the fingerprint of its node (the node and
 * everything upstream, see NodeFingerprint) and is only trusted when `select` finds the same fingerprint on the canvas
 * at Play time. An edited node, or anything below an edited node, is therefore never reused, while a moved or selected
 * one is. Results are kept exactly as received: this module never reads or rewrites an output location.
 */

import { nodeFingerprints, type FingerprintGraph } from './NodeFingerprint';
import { isLoopNode } from './LoopTopology';
import { downstreamNodes, orderedAncestorUnits, requiredFeeds, targetUnit, unitMembers } from './PartialRunScope';

/** One port's result as the platform reported it; only `status` is looked at. */
export interface CachedPort {
    status?: string;
    [key: string]: unknown;
}

export type NodeOutputs = Record<string, CachedPort>;
export type NodeToOutputsMap = Record<string, NodeOutputs>;

export interface CacheEntry {
    readonly fingerprint: string;
    /** Status the node had in the run that produced the result (SUCCESS or WARNING); shown on the canvas. */
    readonly status: string;
    /** The run whose outputs these are (where the output viewer reads them from); absent when not known. */
    readonly runId?: string;
    /** The node's run display fields as they were when it ran (see NodeRunData); shown again whenever the result is. */
    readonly runData?: Readonly<Record<string, unknown>>;
    readonly outputs: NodeOutputs;
}

export interface PartialRunCache {
    readonly entries: ReadonlyMap<string, CacheEntry>;
}

/** The error port is not a result; a node that only produced an error has nothing to reuse. */
export const ERROR_PORT_ID = '$error';

export const emptyCache: PartialRunCache = { entries: new Map() };

/** A port the platform accepts as a cached result: present and not failed. */
export function isUsablePort(port: CachedPort | undefined): boolean {
    return !!port && port.status !== 'FAILED';
}

/** The platform's rule for a reusable node: at least one non-error port with a status other than FAILED. */
export function hasReusableOutputs(outputs: NodeOutputs | undefined): boolean {
    return !!outputs && Object.entries(outputs).some(([portId, port]) => portId !== ERROR_PORT_ID && isUsablePort(port));
}

export interface RecordedRun {
    /** The canvas graph the run was started from. */
    graph: FingerprintGraph;
    /** The node whose Play started the run. */
    targetNodeId: string;
    /** Final status of every node of the run's snapshot. */
    nodeStatuses: Readonly<Record<string, string | undefined>>;
    /** The run's outputs for every node, including reused ones. */
    nodeToOutputsMap: Readonly<NodeToOutputsMap>;
    /**
     * Nodes whose result the editor sent along with the request (reused, not executed). Every other unit of the run
     * executed. Left out, every unit of the run counts as executed.
     */
    reusedNodeIds?: ReadonlySet<string>;
    /** Id of the run, kept with each stored result so its outputs can be opened later. */
    runId?: string;
    /**
     * The run display fields (see NodeRunData) each node reported, by node id. A reused node reports none in the run
     * that reused it, so its entry keeps what it had when it ran.
     */
    nodeRunData?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

function without(entries: ReadonlyMap<string, CacheEntry>, nodeIds: Iterable<string>): Map<string, CacheEntry> {
    const next = new Map(entries);
    for (const id of nodeIds) {
        next.delete(id);
    }
    return next;
}

/**
 * Stores what the run produced: the nodes of the target unit and of every ancestor unit that ran or was reused, as long
 * as they succeeded and hold a reusable output (a reused node is stored again with the same result, which is harmless).
 * Nodes that were not requested or did not succeed are never stored. Everything downstream of the target unit was
 * computed from the previous output of the unit, so its entries are dropped, as are the old entries of the target unit.
 */
export function record(cache: PartialRunCache, run: RecordedRun): PartialRunCache {
    const unit = targetUnit(run.targetNodeId, run.graph);
    const fingerprints = nodeFingerprints(run.graph);
    const targetMembers = unitMembers(unit, run.graph);
    const next = without(cache.entries, [...targetMembers, ...downstreamNodes(unit, run.graph)]);
    const runUnits = [unit, ...orderedAncestorUnits(unit, run.graph)];
    const recorded = new Set<string>();
    for (const unitId of runUnits) {
        // A loop that did not complete may hold members from earlier iterations only: none of them is a reusable result.
        const unitStatus = run.nodeStatuses[unitId];
        const loopIncomplete = isLoopNode(run.graph.nodes.find((node) => node.id === unitId)?.type ?? '')
            && unitStatus !== 'SUCCESS' && unitStatus !== 'WARNING';
        if (loopIncomplete) {
            continue;
        }
        for (const nodeId of unitMembers(unitId, run.graph)) {
            const status = run.nodeStatuses[nodeId];
            const outputs = run.nodeToOutputsMap[nodeId];
            const fingerprint = fingerprints.get(nodeId);
            if ((status === 'SUCCESS' || status === 'WARNING') && fingerprint !== undefined && hasReusableOutputs(outputs)) {
                const earlier = cache.entries.get(nodeId);
                const reported = run.nodeRunData?.[nodeId];
                const runData = reported && Object.keys(reported).length > 0
                    ? reported
                    : (earlier?.fingerprint === fingerprint ? earlier.runData : undefined);
                next.set(nodeId, { fingerprint, status: status as string, runId: run.runId, runData, outputs });
                recorded.add(nodeId);
            }
        }
    }
    // A unit that executed produced a new result, so whatever was computed from its previous one (a side branch below
    // it, for instance) is no longer valid, exactly as if the user had reset it. Only what this run recorded stays.
    const reused = run.reusedNodeIds ?? new Set<string>();
    for (const unitId of runUnits) {
        if ([...unitMembers(unitId, run.graph)].some((id) => reused.has(id))) {
            continue;
        }
        for (const id of downstreamNodes(unitId, run.graph)) {
            if (!recorded.has(id)) {
                next.delete(id);
            }
        }
    }
    return { entries: dropOrphans(next, run.graph, [...orderedAncestorUnits(unit, run.graph), unit]) };
}

/**
 * Keeps the cache consistent after a run: a unit keeps its entries only while every unit feeding it still has a valid
 * entry (matching fingerprint). A node that succeeded after an ancestor whose result is not reusable (for example an
 * ancestor with only an error output) is therefore not cached either. Units are visited sources first, so the drop
 * cascades.
 */
function dropOrphans(entries: Map<string, CacheEntry>, graph: FingerprintGraph, unitsSourcesFirst: ReadonlyArray<string>): Map<string, CacheEntry> {
    const fingerprints = nodeFingerprints(graph);
    const hasValid = (unit: string): boolean => [...unitMembers(unit, graph)].some((id) => {
        const entry = entries.get(id);
        return !!entry && entry.fingerprint === fingerprints.get(id);
    });
    const owner = new Map<string, string>();
    unitsSourcesFirst.forEach((unit) => unitMembers(unit, graph).forEach((id) => owner.set(id, unit)));
    for (const unit of unitsSourcesFirst) {
        const orphan = requiredFeeds(unit, graph).some((feed) => {
            const feeder = owner.get(feed.sourceNodeId);
            return feeder !== undefined && !hasValid(feeder);
        });
        if (orphan) {
            unitMembers(unit, graph).forEach((id) => entries.delete(id));
        }
    }
    return entries;
}

/** Removes exactly the given nodes' entries (Reset). */
export function evict(cache: PartialRunCache, nodeIds: Iterable<string>): PartialRunCache {
    return { entries: without(cache.entries, nodeIds) };
}

interface Feed {
    sourceNodeId: string;
    sourcePortId: string;
}

/**
 * What to send for a Play on `targetNodeId`: the still-valid entries of the nodes in the units in front of the target.
 * Anything missing, edited (fingerprint changed) or whose needed port failed is simply left out: the platform runs those ancestors itself. A loop in front of the target is sent
 * only when every node inside it has a valid result (it is then reused whole); otherwise it is run again, and neither
 * it nor anything fed by it is sent. The drop cascades forward: a cached node is
 * also left out when any ancestor it depends on was left out (that ancestor runs again, so the node's cached output can
 * no longer be trusted, and the platform refuses a reused node whose own ancestors are not reused). Nothing of the
 * target unit or below it is ever included.
 */
export function select(cache: PartialRunCache, graph: FingerprintGraph, targetNodeId: string): NodeToOutputsMap {
    const unit = targetUnit(targetNodeId, graph);
    const fingerprints = nodeFingerprints(graph);
    const validEntry = (nodeId: string): CacheEntry | undefined => {
        const entry = cache.entries.get(nodeId);
        return entry && entry.fingerprint === fingerprints.get(nodeId) ? entry : undefined;
    };
    const loopFullyCached = (loopId: string): boolean => [...unitMembers(loopId, graph)]
        .filter((id) => !isLoopNode(graph.nodes.find((node) => node.id === id)?.type ?? ''))
        .every((id) => validEntry(id) !== undefined);
    const ancestorUnitIds = orderedAncestorUnits(unit, graph);
    const feedsByUnit = feedsPerAncestorUnit(unit, ancestorUnitIds, graph);
    const nodeToOutputsMap: NodeToOutputsMap = {};
    const owner = new Map<string, string>();
    ancestorUnitIds.forEach((ancestor) => unitMembers(ancestor, graph).forEach((id) => owner.set(id, ancestor)));
    const kept = new Set<string>();
    for (const ancestor of ancestorUnitIds) {
        // Sources come first, so every unit feeding this one has already been decided.
        const feederDropped = requiredFeeds(ancestor, graph).some((feed) => {
            const feeder = owner.get(feed.sourceNodeId);
            return feeder !== undefined && !kept.has(feeder);
        });
        if (feederDropped) {
            continue;
        }
        // A loop in front of the target is reused only as a whole: every node inside it (nested loops included) needs a
        // valid result. The loop node's own entry is optional (it only exists when the loop carried variables). A loop
        // that is not fully cached is run completely by the platform, which drops the cached members, so none is sent
        // and (through `kept`) nothing fed by it is sent either.
        if (isLoopNode(graph.nodes.find((node) => node.id === ancestor)?.type ?? '') && !loopFullyCached(ancestor)) {
            continue;
        }
        const needed = feedsByUnit.get(ancestor) ?? [];
        const portFailed = needed.some((feed) => {
            const entry = validEntry(feed.sourceNodeId);
            return !entry || !isUsablePort(entry.outputs[feed.sourcePortId]);
        });
        if (portFailed) {
            continue;
        }
        kept.add(ancestor);
        for (const nodeId of unitMembers(ancestor, graph)) {
            const entry = validEntry(nodeId);
            if (entry) {
                nodeToOutputsMap[nodeId] = entry.outputs;
            }
        }
    }
    return nodeToOutputsMap;
}

/**
 * For every ancestor unit, the ports of its nodes that something in the run consumes (connections into the target unit
 * and between ancestor units), sorted by node and port id. Those results must exist.
 */
function feedsPerAncestorUnit(
    unit: string,
    ancestorUnitIds: ReadonlyArray<string>,
    graph: FingerprintGraph,
): Map<string, Feed[]> {
    const byUnit = new Map<string, Feed[]>();
    const owner = new Map<string, string>();
    ancestorUnitIds.forEach((ancestor) => unitMembers(ancestor, graph).forEach((id) => owner.set(id, ancestor)));
    for (const consumer of [unit, ...ancestorUnitIds]) {
        for (const feed of requiredFeeds(consumer, graph)) {
            const sourceUnit = owner.get(feed.sourceNodeId);
            if (sourceUnit === undefined) {
                continue;
            }
            const list = byUnit.get(sourceUnit) ?? [];
            if (!list.some((known) => known.sourceNodeId === feed.sourceNodeId && known.sourcePortId === feed.sourcePortId)) {
                list.push(feed);
            }
            byUnit.set(sourceUnit, list);
        }
    }
    byUnit.forEach((list) => list.sort((a, b) =>
        a.sourceNodeId.localeCompare(b.sourceNodeId) || a.sourcePortId.localeCompare(b.sourcePortId)));
    return byUnit;
}
