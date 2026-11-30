/**
 * Pure logic for pasting copied nodes onto the canvas: new ids, new positions and loop membership.
 */
import {
    absolutePositionFromParentChain,
    EdgeLike,
    findDropTarget,
    NodeLike,
    orderParentFirst,
    Point,
    toRelativePositionFromParentChain,
} from './LoopTopology';

export interface PastableNode extends NodeLike {
    position: Point;
    parentId?: string;
    selected?: boolean;
}

export interface PastableEdge extends EdgeLike {
    id: string;
}

export interface PasteRequest<N extends PastableNode, E extends PastableEdge> {
    clipboard: { nodes: ReadonlyArray<N>; edges: ReadonlyArray<E> };
    /** Canvas position the copied nodes are centred on. */
    target: Point;
    /** Nodes currently on the canvas; pasted nodes may join a loop among them. */
    existingNodes: ReadonlyArray<NodeLike>;
    nextId: () => string;
}

export interface PasteResult<N extends PastableNode, E extends PastableEdge> {
    nodes: N[];
    edges: E[];
}

/**
 * Builds the nodes and edges to add for a paste.
 *
 * Nodes copied together with their loop stay inside the pasted loop and keep their relative position. The other
 * nodes move as a group so that their centre lands on `target`, then join the innermost expanded loop under their new
 * position, as a node dropped from the palette does. A node whose loop is not on the canvas becomes top-level.
 */
export function preparePaste<N extends PastableNode, E extends PastableEdge>(
    { clipboard, target, existingNodes, nextId }: PasteRequest<N, E>,
): PasteResult<N, E> {
    const { nodes, edges } = clipboard;

    // Step 1: give every copied node its new id up front, so a node can be linked to its (new) loop even when the loop
    // comes later in the clipboard.
    const newIds = new Map(nodes.map((node) => [node.id, nextId()]));
    const parentOf = (node: N): string | undefined => node.parentNode ?? node.parentId ?? undefined;
    // "Top of the copy" = a node that is not inside another copied node (a plain node, a loop, or a member whose
    // loop was not copied). Only these nodes are moved and re-parented; members of a copied loop travel with it.
    const isTopOfCopy = (node: N): boolean => !newIds.has(parentOf(node) ?? '');

    // Step 2: work out where each copied node was on the canvas. A member's `position` is relative to its loop, so the
    // loop chain is needed to get the absolute position. The copied nodes win over canvas nodes with the same id,
    // because they are what the user copied (the original may have been moved or deleted since).
    const sourceGraph = {
        nodes: [...nodes, ...existingNodes.filter((node) => !newIds.has(node.id))],
        edges: [],
    };
    const sourceAbsolute = (node: N): Point => absolutePositionFromParentChain(node.id, sourceGraph);

    // Step 3: find how far to shift the copy so that its centre lands on the target. The centre only uses the top-level
    // nodes: member positions are relative to their loop and would skew it. If every node is inside another copied
    // node (a malformed clipboard), fall back to all nodes so the maths stays finite.
    const tops = nodes.filter(isTopOfCopy);
    const anchors = (tops.length > 0 ? tops : [...nodes]).map(sourceAbsolute);
    const center = {
        x: (Math.min(...anchors.map((p) => p.x)) + Math.max(...anchors.map((p) => p.x))) / 2,
        y: (Math.min(...anchors.map((p) => p.y)) + Math.max(...anchors.map((p) => p.y))) / 2,
    };
    const offset = { x: target.x - center.x, y: target.y - center.y };
    const canvas = { nodes: existingNodes, edges: [] };

    // Step 4: build the pasted nodes.
    const pasted = nodes.map((node): N => {
        // `parentId` is React Flow's newer name for `parentNode`; only `parentNode` is written back, so a stale
        // `parentId` pointing at the old loop never survives.
        const { parentId: _parentId, ...rest } = node;
        const base = { ...rest, id: newIds.get(node.id)!, selected: true, positionAbsolute: undefined };

        // Member of a copied loop: attach it to the pasted loop and keep its position, which is relative to that loop
        // and so already correct after the loop moves.
        const parent = parentOf(node);
        if (parent && newIds.has(parent)) {
            return { ...base, parentNode: newIds.get(parent) } as N;
        }

        // Top of the copy: move it by the shared offset, then let it join the loop under its new spot (the same rule
        // as dropping a node from the palette). Over no loop it becomes top-level. Either way the stored position is
        // made relative to whichever loop it ended up in.
        const absolute = sourceAbsolute(node);
        const moved = { x: absolute.x + offset.x, y: absolute.y + offset.y };
        const loopId = findDropTarget(moved, canvas);
        return {
            ...base,
            parentNode: loopId,
            position: toRelativePositionFromParentChain(moved, loopId, canvas),
        } as N;
    });

    // Step 5: copy only the edges that connect two copied nodes, pointing them at the new ids. An edge to a node that
    // was not copied would otherwise point at a node that does not exist.
    const pastedEdges = edges
        .filter((edge) => newIds.has(edge.source) && newIds.has(edge.target))
        .map((edge): E => {
            const source = newIds.get(edge.source)!;
            const targetId = newIds.get(edge.target)!;
            return { ...edge, id: `${source}-${targetId}`, source, target: targetId };
        });

    // React Flow needs a loop before its members in the node list.
    return { nodes: orderParentFirst(pasted), edges: pastedEdges };
}
