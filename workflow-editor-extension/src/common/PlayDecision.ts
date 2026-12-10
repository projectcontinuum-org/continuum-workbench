/**
 * Whether a Run or a Play may start, and with what: one pure decision, so the order of the checks is specified and
 * tested instead of living inside a hook.
 *
 * The rule the Play decision pins: the results sent to the platform as reused (`nodeToOutputsMap`) are exactly the
 * results the check of unregistered node types assumes are reused. A node type the registry does not know cannot run,
 * so a start that would have to execute one is refused before anything is sent. What is executed follows from what is
 * reused: an ancestor without a valid cached result is run again by the platform, and so is everything that depends
 * on it (see `executionImpact`).
 */
import type { EdgeLike } from './LoopTopology';
import type { FingerprintGraph, FingerprintNodeLike } from './NodeFingerprint';
import type { NodeToOutputsMap, PartialRunCache } from './PartialRunCache';
import { select } from './PartialRunCache';
import { playRejectedMessage } from './PartialRunMessages';
import { isRefused, Preparation } from './RunPreparation';
import { fullRunBlock, playBlock, UnregisteredNodeLike } from './UnregisteredNodeBlock';

type StartNode = FingerprintNodeLike & UnregisteredNodeLike;

export type PlayDecision<N extends StartNode, E extends EdgeLike> =
    | { kind: 'rejected'; message: string }
    | {
        kind: 'start';
        /** The graph to send and to remember for settling the run. */
        graph: FingerprintGraph & { nodes: ReadonlyArray<N>; edges: ReadonlyArray<E> };
        /** The reused results to send; their keys are the nodes the platform does not execute. */
        nodeToOutputsMap: NodeToOutputsMap;
    };

/**
 * A Play of `targetNodeId` from the prepared graph and the results cached so far. Nothing starts when the preparation
 * was refused (the definitions could not be refreshed) or when the Play would have to execute an unregistered node.
 */
export function decidePlay<N extends StartNode, E extends EdgeLike>(
    preparation: Preparation<N, E>,
    cache: PartialRunCache,
    targetNodeId: string,
): PlayDecision<N, E> {
    if (isRefused(preparation)) {
        return { kind: 'rejected', message: playRejectedMessage(preparation.error) };
    }
    const graph = { nodes: preparation.nodes, edges: preparation.edges };
    // Ancestors without a valid cached result are left out: the platform runs them in the same run.
    const nodeToOutputsMap = select(cache, graph, targetNodeId);
    const blocked = playBlock(preparation.nodes, graph, targetNodeId, new Set(Object.keys(nodeToOutputsMap)), preparation.unregistered);
    if (blocked) {
        return { kind: 'rejected', message: playRejectedMessage(blocked) };
    }
    return { kind: 'start', graph, nodeToOutputsMap };
}

export type RunDecision<N extends StartNode, E extends EdgeLike> =
    | { kind: 'rejected'; message: string }
    | { kind: 'start'; nodes: ReadonlyArray<N>; edges: ReadonlyArray<E> };

/** A full Run executes every node: it starts only from a prepared graph without an unregistered node. */
export function decideRun<N extends StartNode, E extends EdgeLike>(preparation: Preparation<N, E>): RunDecision<N, E> {
    if (isRefused(preparation)) {
        return { kind: 'rejected', message: preparation.error };
    }
    const blocked = fullRunBlock(preparation.nodes, preparation.unregistered);
    if (blocked) {
        return { kind: 'rejected', message: blocked };
    }
    return { kind: 'start', nodes: preparation.nodes, edges: preparation.edges };
}
