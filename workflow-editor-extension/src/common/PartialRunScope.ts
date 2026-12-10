/**
 * Which nodes a partial run touches, worked out at the level of "units".
 *
 * A unit is a node, or an outermost loop together with everything inside it: the platform runs a loop as a whole, so
 * running a node inside a loop runs the entire loop, and a loop counts as having a result when it or any member has one.
 * Edges inside a unit are irrelevant to what must come before it; only edges between units matter.
 */

import {
    descendants,
    enclosingLoops,
    isLoopNode,
    type EdgeLike,
    type GraphLike,
} from './LoopTopology';

/** A connection that enters a unit from outside: the result of that source port must be available to run the unit. */
export interface RequiredFeed {
    sourceNodeId: string;
    sourcePortId: string;
}

/** The unit a node belongs to: its outermost enclosing loop, else the node itself. */
export function unitOf(nodeId: string, graph: GraphLike): string {
    return enclosingLoops(nodeId, graph)[0]?.loopId ?? nodeId;
}

/** The unit that running `nodeId` executes (same rule as {@link unitOf}, named for the call sites). */
export function targetUnit(nodeId: string, graph: GraphLike): string {
    return unitOf(nodeId, graph);
}

/** Every node id of a unit: the unit itself and, for a loop, all its (nested) members. */
export function unitMembers(unitId: string, graph: GraphLike): ReadonlySet<string> {
    const node = graph.nodes.find((candidate) => candidate.id === unitId);
    const members = new Set<string>([unitId]);
    if (node && isLoopNode(node.type ?? '')) {
        descendants(unitId, graph).forEach((id) => members.add(id));
    }
    return members;
}

interface UnitEdges {
    readonly predecessors: Map<string, Set<string>>;
    readonly successors: Map<string, Set<string>>;
}

function unitEdges(graph: GraphLike): UnitEdges {
    const unitByNode = new Map(graph.nodes.map((node) => [node.id, unitOf(node.id, graph)]));
    const predecessors = new Map<string, Set<string>>();
    const successors = new Map<string, Set<string>>();
    const add = (map: Map<string, Set<string>>, key: string, value: string): void => {
        const set = map.get(key) ?? new Set<string>();
        set.add(value);
        map.set(key, set);
    };
    for (const edge of graph.edges) {
        const sourceUnit = unitByNode.get(edge.source);
        const targetUnitId = unitByNode.get(edge.target);
        if (sourceUnit === undefined || targetUnitId === undefined || sourceUnit === targetUnitId) {
            continue;
        }
        add(predecessors, targetUnitId, sourceUnit);
        add(successors, sourceUnit, targetUnitId);
    }
    return { predecessors, successors };
}

function reachable(start: string, next: Map<string, Set<string>>): Set<string> {
    const seen = new Set<string>();
    const stack = [...(next.get(start) ?? [])];
    while (stack.length > 0) {
        const unit = stack.pop() as string;
        if (seen.has(unit)) {
            continue;
        }
        seen.add(unit);
        (next.get(unit) ?? new Set()).forEach((following) => stack.push(following));
    }
    seen.delete(start);
    return seen;
}

function membersOfUnits(units: Iterable<string>, graph: GraphLike): Set<string> {
    const nodes = new Set<string>();
    for (const unit of units) {
        unitMembers(unit, graph).forEach((id) => nodes.add(id));
    }
    return nodes;
}

/** Units (by id) that must have produced a result before `unitId` can run, transitively. */
export function ancestorUnits(unitId: string, graph: GraphLike): Set<string> {
    return reachable(unitId, unitEdges(graph).predecessors);
}

/** All node ids of the ancestor units of a target unit (loop ancestors expand to all their members). */
export function ancestorNodes(unitId: string, graph: GraphLike): Set<string> {
    return membersOfUnits(ancestorUnits(unitId, graph), graph);
}

/** All node ids of the units downstream of `unitId`, excluding the unit itself. */
export function downstreamNodes(unitId: string, graph: GraphLike): Set<string> {
    return membersOfUnits(reachable(unitId, unitEdges(graph).successors), graph);
}

/** What Reset clears for a node: its whole unit and every node of every unit downstream of it. */
export function resetScope(nodeId: string, graph: GraphLike): Set<string> {
    const unit = unitOf(nodeId, graph);
    const scope = new Set(unitMembers(unit, graph));
    downstreamNodes(unit, graph).forEach((id) => scope.add(id));
    return scope;
}

/** The union of the reset scopes of several nodes (a loop counts as one unit in each). */
export function resetScopeOfAll(nodeIds: Iterable<string>, graph: GraphLike): Set<string> {
    const scope = new Set<string>();
    for (const nodeId of nodeIds) {
        resetScope(nodeId, graph).forEach((id) => scope.add(id));
    }
    return scope;
}

/** Connections entering the unit from outside, once per source port, in a deterministic order. */
export function requiredFeeds(unitId: string, graph: GraphLike): RequiredFeed[] {
    const members = unitMembers(unitId, graph);
    const feeds = new Map<string, RequiredFeed>();
    for (const edge of graph.edges as ReadonlyArray<EdgeLike>) {
        if (members.has(edge.target) && !members.has(edge.source)) {
            const sourcePortId = edge.sourceHandle ?? '';
            feeds.set(JSON.stringify([edge.source, sourcePortId]), { sourceNodeId: edge.source, sourcePortId });
        }
    }
    return [...feeds.values()].sort((a, b) =>
        a.sourceNodeId.localeCompare(b.sourceNodeId) || a.sourcePortId.localeCompare(b.sourcePortId));
}

/**
 * The ancestor units of a target unit with sources first (a unit comes after every unit that feeds it), ties broken by
 * id so the order is the same on every run. Used to name the first node without a result.
 */
export function orderedAncestorUnits(unitId: string, graph: GraphLike): string[] {
    const ancestors = ancestorUnits(unitId, graph);
    const { predecessors } = unitEdges(graph);
    const remaining = new Set(ancestors);
    const ordered: string[] = [];
    while (remaining.size > 0) {
        const ready = [...remaining]
            .filter((unit) => [...(predecessors.get(unit) ?? [])].every((before) => !remaining.has(before)))
            .sort((a, b) => a.localeCompare(b));
        // A cyclic graph can never be run; fall back to id order instead of looping forever.
        const next = ready[0] ?? [...remaining].sort((a, b) => a.localeCompare(b))[0];
        ordered.push(next);
        remaining.delete(next);
    }
    return ordered;
}

/**
 * What a Play executes again: the target unit and every ancestor unit none of whose nodes was sent as a reused result,
 * plus everything below them (`downstream`), whose results are no longer trustworthy while and after they run.
 */
export function executionImpact(
    targetNodeId: string,
    reusedNodeIds: ReadonlySet<string>,
    graph: GraphLike,
): { executing: Set<string>; downstream: Set<string> } {
    const target = targetUnit(targetNodeId, graph);
    const executing = new Set<string>();
    const downstream = new Set<string>();
    for (const unitId of [target, ...orderedAncestorUnits(target, graph)]) {
        const members = unitMembers(unitId, graph);
        if ([...members].some((id) => reusedNodeIds.has(id))) {
            continue;
        }
        members.forEach((id) => executing.add(id));
        downstreamNodes(unitId, graph).forEach((id) => downstream.add(id));
    }
    return { executing, downstream };
}
