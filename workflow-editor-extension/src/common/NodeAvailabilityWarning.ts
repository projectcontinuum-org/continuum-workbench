/**
 * Which nodes of a workflow can no longer be run as registered, for the warning banner at the top of the editor.
 *
 * The platform reports, per node type id, whether the node is live (`LIVE`), its registration has expired (`EXPIRED`)
 * or it is not registered at all (`UNKNOWN`). Only the last two are worth a warning; the workflow itself is untouched.
 * Structural types only, so the node:test specs compile on their own.
 */
import { distinctNodeModels, } from './NodeDefinitionRefresh';
import type { NodeLike } from './NodeDefinitionMerge';

export type NodeAvailabilityStatus = 'LIVE' | 'EXPIRED' | 'UNKNOWN';

export interface NodeAvailabilityItemLike {
    nodeId: string;
    status: NodeAvailabilityStatus | string;
}

export interface UnavailableNodeEntry {
    /** The node type id (what the platform knows the node by). */
    nodeModel: string;
    /** The title of the first workflow node of this type, or the type id when it has none. */
    label: string;
    status: 'EXPIRED' | 'UNKNOWN';
    reason: string;
    /** How many nodes of the workflow use this type. */
    count: number;
}

export const AVAILABILITY_REASON: Record<UnavailableNodeEntry['status'], string> = {
    EXPIRED: 'registration expired',
    UNKNOWN: 'not registered',
};

/** The distinct node type ids used by the workflow, first-seen order: what is sent to the availability check. */
export function collectNodeModels(nodes: ReadonlyArray<NodeLike>): string[] {
    return distinctNodeModels(nodes);
}

/** A stable key of the id set: the same key means the check would ask the same question. */
export function nodeModelsKey(models: ReadonlyArray<string>): string {
    return JSON.stringify([...models].sort());
}

/**
 * The warning entries for the nodes whose type is expired or unregistered, in workflow order; empty when every type is
 * live. A type the answer does not mention is not reported: a partial answer must not raise a false warning.
 */
export function buildAvailabilityWarning(
    nodes: ReadonlyArray<NodeLike>,
    items: ReadonlyArray<NodeAvailabilityItemLike>,
): UnavailableNodeEntry[] {
    const statusById = new Map<string, string>();
    for (const item of items) {
        statusById.set(item.nodeId, item.status);
    }
    const entries = new Map<string, UnavailableNodeEntry>();
    for (const node of nodes) {
        const model = node.data?.nodeModel;
        if (typeof model !== 'string' || model === '') {
            continue;
        }
        const status = statusById.get(model);
        if (status !== 'EXPIRED' && status !== 'UNKNOWN') {
            continue;
        }
        const existing = entries.get(model);
        if (existing) {
            existing.count += 1;
            continue;
        }
        const title = node.data?.title;
        entries.set(model, {
            nodeModel: model,
            label: typeof title === 'string' && title.trim() !== '' ? title : model,
            status,
            reason: AVAILABILITY_REASON[status],
            count: 1,
        });
    }
    return [...entries.values()];
}

/** How many workflow nodes (not node types) are affected. */
export function affectedNodeCount(entries: ReadonlyArray<UnavailableNodeEntry>): number {
    return entries.reduce((sum, entry) => sum + entry.count, 0);
}

/** The short banner message shown while the node list is collapsed. */
export function availabilitySummary(entries: ReadonlyArray<UnavailableNodeEntry>): string {
    const count = affectedNodeCount(entries);
    return count === 1
        ? '1 node in this workflow is not live'
        : `${count} nodes in this workflow are not live`;
}

/** The expansion state to keep when the warning changes: it resets to collapsed once the warning clears. */
export function nextBannerExpanded(expanded: boolean, entries: ReadonlyArray<UnavailableNodeEntry>): boolean {
    return entries.length === 0 ? false : expanded;
}

/** The text a node's offline icon shows (tooltip and accessible name). */
export function nodeUnavailableLabel(entry: Pick<UnavailableNodeEntry, 'reason'>): string {
    return `Node is not live: ${entry.reason}`;
}

/**
 * The offline-icon text per node type id, taken from the result already computed for the banner; a node whose type
 * is not listed shows no icon.
 */
export function unavailableLabelsByModel(entries: ReadonlyArray<UnavailableNodeEntry>): Map<string, string> {
    return new Map(entries.map((entry) => [entry.nodeModel, nodeUnavailableLabel(entry)]));
}

/**
 * The node type of every canvas node, by node id. Only this (not positions, selection or sizes) decides which offline
 * icon a node shows, so two indexes that are equal (`sameNodeModelIndex`) give the same icons whatever else changed.
 */
export function nodeModelIndex(nodes: ReadonlyArray<NodeLike>): ReadonlyMap<string, string> {
    const index = new Map<string, string>();
    for (const node of nodes) {
        const model = node.data?.nodeModel;
        if (typeof model === 'string' && model !== '') {
            index.set(node.id, model);
        }
    }
    return index;
}

/** Whether two indexes name the same node types for the same node ids. */
export function sameNodeModelIndex(left: ReadonlyMap<string, string>, right: ReadonlyMap<string, string>): boolean {
    if (left === right) {
        return true;
    }
    if (left.size !== right.size) {
        return false;
    }
    for (const [id, model] of left) {
        if (right.get(id) !== model) {
            return false;
        }
    }
    return true;
}

/**
 * The lookup a node's offline icon asks: the icon text for the node id, `undefined` when the node's type is live or
 * unknown to the warning. Built from the banner's entries and the node-type index, so a lookup only needs to be
 * replaced when one of those changes, not on every drag tick of the canvas.
 */
export function availabilityLabelLookup(
    entries: ReadonlyArray<UnavailableNodeEntry>,
    index: ReadonlyMap<string, string>,
): (nodeId: string) => string | undefined {
    const labels = unavailableLabelsByModel(entries);
    return (nodeId) => {
        const model = index.get(nodeId);
        return model === undefined ? undefined : labels.get(model);
    };
}

/** What the editor shows of the availability check: the entries of the last good answer and whether the last re-check failed. */
export interface AvailabilityCheckState {
    entries: UnavailableNodeEntry[];
    failed: boolean;
}

export const INITIAL_CHECK_STATE: AvailabilityCheckState = { entries: [], failed: false };

/**
 * Decides what a requested check does: nothing to ask when the workflow has no node types, nothing new to start when
 * the identical question is already in flight, otherwise a call for these node types.
 */
export function planCheck(models: ReadonlyArray<string>, inFlightKey: string | undefined):
    { action: 'reset' } | { action: 'skip' } | { action: 'start'; key: string } {
    if (models.length === 0) {
        return { action: 'reset' };
    }
    const key = nodeModelsKey(models);
    return key === inFlightKey ? { action: 'skip' } : { action: 'start', key };
}

export type AvailabilityCheckOutcome = { ok: true; entries: UnavailableNodeEntry[] } | { ok: false };

/**
 * The state after an answer. An answer to a question that is no longer the latest is ignored. A good answer replaces
 * the entries and clears the failure; a failed one keeps the previous entries and marks the check failed until the next
 * good answer. The same object is returned when nothing changes, so React does not re-render.
 */
export function applyCheckOutcome(
    state: AvailabilityCheckState,
    outcome: AvailabilityCheckOutcome,
    isLatest: boolean,
): AvailabilityCheckState {
    if (!isLatest) {
        return state;
    }
    if (!outcome.ok) {
        return state.failed ? state : { entries: state.entries, failed: true };
    }
    const sameEntries = JSON.stringify(state.entries) === JSON.stringify(outcome.entries);
    if (sameEntries && !state.failed) {
        return state;
    }
    return { entries: sameEntries ? state.entries : outcome.entries, failed: false };
}

/** The state when the workflow has no node types any more: nothing to warn about, nothing failed. */
export function resetCheckState(state: AvailabilityCheckState): AvailabilityCheckState {
    return state.entries.length === 0 && !state.failed ? state : INITIAL_CHECK_STATE;
}

/** The sentence added to the banner when a node is not registered: the platform cannot run it, so runs that include it are refused. */
export function availabilityRunNote(entries: ReadonlyArray<UnavailableNodeEntry>): string | undefined {
    return entries.some((entry) => entry.status === 'UNKNOWN')
        ? 'A node that is not registered cannot run: a Run or Play that includes it is refused until it is registered again.'
        : undefined;
}
