import {
    absolutePosition,
    absolutePositionFromParentChain,
    descendants,
    directMembers,
    findDropTarget,
    GraphLike,
    hasCycleInGraph,
    NodeLike,
    orderParentFirst,
    Point,
    toRelativePositionFromParentChain,
} from './LoopTopology';
import { LOOP_COLLAPSED_HEIGHT, LOOP_COLLAPSED_MIN_WIDTH } from './LoopPresentation';

export type LoopDeleteChoice = 'delete-members' | 'keep-members';

export interface LoopSize {
    width: number;
    height: number;
}

export interface LoopGraph<T extends NodeLike, E extends GraphLike['edges'][number]> {
    nodes: T[];
    edges: E[];
}

/** Reparents a dragged node to the smallest containing Loop, or restores its prior membership on a cycle. */
export function moveDraggedNode<T extends NodeLike, E extends GraphLike['edges'][number]>(
    nodes: T[],
    edges: E[],
    draggedNode: T,
    startNodes: T[],
): { nodes: T[]; refused: boolean } {
    const graph = { nodes, edges };
    const before = startNodes.find((node) => node.id === draggedNode.id);
    // Only where the node was dropped is taken from the dragged node. The dragged node is the canvas's display copy,
    // which can carry display-only fields (run statuses, loop size hints) that must never reach the stored node.
    const currentNodes = nodes.map((node) => node.id === draggedNode.id
        ? {
            ...node,
            position: draggedNode.position,
            positionAbsolute: draggedNode.positionAbsolute,
            selected: (draggedNode as { selected?: boolean }).selected,
        } as T
        : node);
    const positionGraph = {
        nodes: currentNodes.map((node) => node.id === draggedNode.id
            ? { ...node, positionAbsolute: undefined }
            : node),
        edges,
    };
    const absolute = absolutePositionFromParentChain(draggedNode.id, positionGraph);
    const excluded = new Set([draggedNode.id, ...descendants(draggedNode.id, graph)]);
    const center = nodeCenter(draggedNode, absolute);
    const parentId = findDropTarget(center, positionGraph, excluded);
    const proposed = orderParentFirst(currentNodes.map((node) => node.id === draggedNode.id
        ? {
            ...node,
            parentId,
            position: toRelativePositionFromParentChain(absolute, parentId, positionGraph),
            positionAbsolute: undefined,
        } as T
        : node));

    if (!hasCycleInGraph({ nodes: proposed, edges })) {
        return { nodes: proposed, refused: false };
    }
    return { nodes: restoreMembership(nodes, before), refused: true };
}

function nodeCenter(node: NodeLike, absolute: Point): Point {
    const width = nodeDimension(node.width, node.style?.width, node.type === 'Loop' ? 520 : 172);
    const height = nodeDimension(node.height, node.style?.height, node.type === 'Loop' ? 320 : 36);
    return { x: absolute.x + width / 2, y: absolute.y + height / 2 };
}

function restoreMembership<T extends NodeLike>(nodes: T[], before?: T): T[] {
    if (!before) return nodes;
    return nodes.map((node) => node.id === before.id
        ? { ...node, parentId: before.parentId, position: before.position, positionAbsolute: undefined } as T
        : node);
}

/** An expanded loop is never smaller than its collapsed box, so collapsing never makes it grow and the header always fits. */
export const LOOP_COLLAPSED_MIN_SIZE: LoopSize = { width: LOOP_COLLAPSED_MIN_WIDTH, height: LOOP_COLLAPSED_HEIGHT };

/**
 * The one clamp for a loop's size: at least the collapsed box and, when given, the member-derived minimum. Used for
 * resizing and for displaying a saved size that is too small (the stored value is not rewritten).
 */
export function clampLoopSize(size: LoopSize, memberMinimum?: LoopSize): LoopSize {
    return {
        width: Math.max(size.width, LOOP_COLLAPSED_MIN_SIZE.width, memberMinimum?.width ?? 0),
        height: Math.max(size.height, LOOP_COLLAPSED_MIN_SIZE.height, memberMinimum?.height ?? 0),
    };
}

/** Returns the minimum expanded dimensions that keep every direct member inside the loop box. */
export function loopMinimumSize(loopId: string, graph: GraphLike): LoopSize {
    const members = directMembers(loopId, graph);
    const memberNodes = graph.nodes.filter((node) => members.has(node.id));
    const contentWidth = Math.max(0, ...memberNodes.map((node) =>
        (node.position?.x ?? 0) + nodeDimension(node.width, node.style?.width, 172)));
    const contentHeight = Math.max(0, ...memberNodes.map((node) =>
        (node.position?.y ?? 0) + nodeDimension(node.height, node.style?.height, 36)));
    return clampLoopSize({ width: Math.max(240, contentWidth + 24), height: Math.max(120, contentHeight + 72) });
}

/** Use persisted expanded dimensions, but never let the member bounds overflow the rendered box. */
export function loopDisplaySize(loopId: string, graph: GraphLike): LoopSize {
    const loop = graph.nodes.find((node) => node.id === loopId);
    const minimum = loopMinimumSize(loopId, graph);
    return {
        width: Math.max(nodeDimension(loop?.width, loop?.style?.width, 520), minimum.width),
        height: Math.max(nodeDimension(loop?.height, loop?.style?.height, 320), minimum.height),
    };
}

/** Returns saved/default dimensions without growing an editor box to follow a moving member. */
export function loopStoredSize(loopId: string, graph: GraphLike): LoopSize {
    const loop = graph.nodes.find((node) => node.id === loopId);
    return {
        width: nodeDimension(loop?.width, loop?.style?.width, 520),
        height: nodeDimension(loop?.height, loop?.style?.height, 320),
    };
}

/** The size an expanded loop is drawn at: its saved size, lifted to the collapsed minimum when that is larger. */
export function loopExpandedDrawnSize(loopId: string, graph: GraphLike): LoopSize {
    return clampLoopSize(loopStoredSize(loopId, graph));
}

/** Persists React Flow resize dimensions in both the node fields and its serialized style. */
export function persistLoopResize<T extends NodeLike>(nodes: T[], loopId: string, size: LoopSize): T[] {
    return nodes.map((node) => node.id === loopId
        ? { ...node, width: size.width, height: size.height, style: { ...node.style, ...size } } as T
        : node);
}

/** Removes selected nodes and applies the explicit policy for members of selected loops. */
export function deleteSelectedGraph<T extends NodeLike, E extends GraphLike['edges'][number]>(
    nodes: T[],
    edges: E[],
    selectedIds: ReadonlySet<string>,
    choice: LoopDeleteChoice,
): LoopGraph<T, E> {
    const graph: GraphLike = { nodes, edges };
    const selectedLoops = nodes.filter((node) => selectedIds.has(node.id) && node.type === 'Loop');
    const deleteIds = new Set(selectedIds);
    if (choice === 'delete-members') {
        selectedLoops.forEach((loop) => descendants(loop.id, graph).forEach((id) => deleteIds.add(id)));
    }
    const deletedLoopIds = new Set(selectedLoops.map((loop) => loop.id));
    const nextNodes = nodes.filter((node) => !deleteIds.has(node.id)).map((node) => {
        if (!node.parentId || !deletedLoopIds.has(node.parentId)) return node;
        const absolute = absolutePosition(node.id, graph);
        return { ...node, parentId: undefined, position: absolute, positionAbsolute: undefined } as T;
    });
    const nextEdges = edges.filter((edge) => !deleteIds.has(edge.source) && !deleteIds.has(edge.target));
    return { nodes: nextNodes, edges: nextEdges };
}

function nodeDimension(value: number | null | undefined, styled: number | string | undefined, fallback: number): number {
    const parsed = value ?? (typeof styled === 'number' ? styled : Number.parseFloat(styled ?? ''));
    return Number.isFinite(parsed) ? parsed : fallback;
}
