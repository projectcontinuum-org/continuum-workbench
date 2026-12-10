/**
 * The consistency rule of the editor's partial runs: a node that has a result (shown on the canvas, offering Reset, or
 * held in the session cache) never has an ancestor without one, so the workflow can never be left in a state where a
 * result stands on top of a missing one. Used by the specs to check every operation that adds or removes results.
 */

import { nodeFingerprints, type FingerprintGraph } from './NodeFingerprint';
import type { PartialRunCache } from './PartialRunCache';
import { ancestorUnits, unitMembers, unitOf } from './PartialRunScope';
import type { EditorRunState } from './EditorRunState';
import { nodeHasOutputs, nodeRunStatus } from './NodePlayPresentation';

/**
 * Pairs "node <- ancestor" where the node has a result and the ancestor (a unit counts as having a result when it or
 * any of its members has one) does not. Empty when the state is consistent.
 */
export function resultlessAncestorViolations(graph: FingerprintGraph, hasResult: (nodeId: string) => boolean): string[] {
    return violatingPairs(graph, hasResult).map(([nodeId, ancestor]) => `${nodeId} <- ${ancestor}`).sort();
}

/** The nodes that have a result while one of their ancestors has none. Empty when the state is consistent. */
export function nodesWithResultlessAncestor(graph: FingerprintGraph, hasResult: (nodeId: string) => boolean): string[] {
    return [...new Set(violatingPairs(graph, hasResult).map(([nodeId]) => nodeId))];
}

function violatingPairs(graph: FingerprintGraph, hasResult: (nodeId: string) => boolean): Array<[string, string]> {
    const unitHasResult = (unit: string): boolean => [...unitMembers(unit, graph)].some(hasResult);
    const violations: Array<[string, string]> = [];
    for (const node of graph.nodes) {
        if (!hasResult(node.id)) {
            continue;
        }
        for (const ancestor of ancestorUnits(unitOf(node.id, graph), graph)) {
            if (!unitHasResult(ancestor)) {
                violations.push([node.id, ancestor]);
            }
        }
    }
    return violations;
}

/** Whether a cache entry is trusted for this graph: its fingerprint still matches. */
export function cacheHasResult(cache: PartialRunCache, graph: FingerprintGraph): (nodeId: string) => boolean {
    const fingerprints = nodeFingerprints(graph);
    return (nodeId) => {
        const entry = cache.entries.get(nodeId);
        return !!entry && entry.fingerprint === fingerprints.get(nodeId);
    };
}

/** Whether the canvas shows a result for the node: an executed status the user has not reset, or outputs to view. */
export function overlayHasResult(state: EditorRunState): (nodeId: string) => boolean {
    return (nodeId) => {
        const status = nodeRunStatus(nodeId, state);
        return nodeHasOutputs(nodeId, state) || status === 'SUCCESS' || status === 'WARNING' || status === 'FAILED';
    };
}
