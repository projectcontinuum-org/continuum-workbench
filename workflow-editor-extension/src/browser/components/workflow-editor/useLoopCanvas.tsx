import React from 'react';
import {
    applyNodeChanges,
    Connection,
    Edge,
    Node,
    NodeChange,
} from 'reactflow';
import {
    collapsedView,
    GraphLike,
    withLoopScopedEdgeClass,
    wouldCreateCycle,
} from '../../../common/LoopTopology';
import { LOOP_COLLAPSED_HEIGHT, loopCollapsedWidth } from '../../../common/LoopPresentation';
import {
    deleteSelectedGraph,
    LoopDeleteChoice,
    loopMinimumSize,
    loopExpandedDrawnSize,
    clampLoopSize,
    moveDraggedNode,
    persistLoopResize,
} from '../../../common/LoopCanvasOperations';
import { EditorRunState } from '../../../common/EditorRunState';
import { overlayEdges, overlayNodes } from '../../../common/RunStatusOverlay';
import { BaseCanvasNodeRenderer, LoopCanvasNodeContextValue, LoopCanvasNodeRenderer } from './LoopCanvasNode';
import { selectedEdgeIds, targetsOfRemovedEdges, withoutEdgeIds } from '../../../common/EdgeDeletion';

interface UseLoopCanvasOptions<T extends Node, E extends Edge> {
    nodes: T[];
    edges: E[];
    setNodes: React.Dispatch<React.SetStateAction<T[]>>;
    setEdges: React.Dispatch<React.SetStateAction<E[]>>;
    /** True when editing is not allowed: the workflow is active, or a run owns the editor. */
    isActive: boolean;
    /** The last run's statuses are drawn over the canvas without touching the stored nodes. */
    runState: EditorRunState;
    onHistoryChange?: () => void;
    onTopologyError?: (message: string) => void;
    onConfirmLoopDelete?: (loopCount: number) => Promise<LoopDeleteChoice | undefined>;
    /** Called after edges were really deleted, with the nodes they fed, so the owner can reset those nodes and everything downstream. */
    onEdgesRemoved?: (targetNodeIds: string[]) => void;
    onOpenSettings?: (nodeId: string) => void;
}

interface NodeRenderingOptions<T extends Node, E extends Edge> {
    nodes: T[];
    edges: E[];
    setNodes: React.Dispatch<React.SetStateAction<T[]>>;
    isActive: boolean;
    runState: EditorRunState;
    onHistoryChange?: () => void;
    onOpenSettings?: (nodeId: string) => void;
}

interface TopologyHandlerOptions<T extends Node, E extends Edge> {
    nodes: T[];
    edges: E[];
    setNodes: React.Dispatch<React.SetStateAction<T[]>>;
    isActive: boolean;
    onHistoryChange?: () => void;
    onTopologyError?: (message: string) => void;
}

export function useLoopCanvas<T extends Node, E extends Edge>(options: UseLoopCanvasOptions<T, E>) {
    const rendering = useLoopNodeRendering(options);
    const topology = useLoopTopologyHandlers(options);
    const deletion = useLoopDeletion(options);
    return { ...rendering, ...topology, ...deletion };
}

function useLoopNodeRendering<T extends Node, E extends Edge>({
    nodes,
    edges,
    setNodes,
    isActive,
    runState,
    onHistoryChange,
    onOpenSettings,
}: NodeRenderingOptions<T, E>) {
    const toggleLoopCollapsed = React.useCallback((loopId: string) => {
        if (isActive) return;
        setNodes((current) => current.map((node) => node.id === loopId
            ? { ...node, data: { ...node.data, collapsed: !node.data?.collapsed } }
            : node));
        window.setTimeout(() => onHistoryChange?.(), 0);
    }, [isActive, onHistoryChange, setNodes]);
    const resizeLoop = React.useCallback((loopId: string, width: number, height: number) => {
        if (isActive) return;
        setNodes((current) => persistLoopResize(current, loopId, clampLoopSize({ width, height }, loopMinimumSize(loopId, { nodes: current, edges: [] }))));
    }, [isActive, setNodes]);
    const finishLoopResize = React.useCallback(() => {
        if (isActive) return;
        window.setTimeout(() => onHistoryChange?.(), 0);
    }, [isActive, onHistoryChange]);
    const graph = React.useMemo((): GraphLike => ({ nodes, edges }), [nodes, edges]);
    const nodeTypes = React.useMemo(() => ({
        BaseNode: BaseCanvasNodeRenderer,
        Loop: LoopCanvasNodeRenderer,
    }), []);
    const nodeContext = React.useMemo<LoopCanvasNodeContextValue>(() => ({
        graph,
        toggleCollapsed: toggleLoopCollapsed,
        resize: resizeLoop,
        finishResize: finishLoopResize,
        openSettings: onOpenSettings,
    }), [finishLoopResize, graph, onOpenSettings, resizeLoop, toggleLoopCollapsed]);
    const scopedEdges = React.useMemo(() => withLoopScopedEdgeClass(nodes, edges), [nodes, edges]);
    const collapsed = React.useMemo(() => collapsedView(nodes, scopedEdges), [nodes, scopedEdges]);
    const displayNodes = React.useMemo(() => overlayNodes(makeDisplayNodes(nodes, graph, collapsed.hiddenNodeIds), runState), [
        collapsed.hiddenNodeIds, graph, nodes, runState,
    ]);
    const displayEdges = React.useMemo(() => overlayEdges(collapsed.displayEdges, runState), [collapsed.displayEdges, runState]);
    return { displayNodes, displayEdges, nodeTypes, nodeContext };
}

function makeDisplayNodes(
    nodes: Node[],
    graph: GraphLike,
    hiddenNodeIds: ReadonlySet<string>,
): Node[] {
    return nodes.map((node) => {
        if (node.type !== 'Loop') return { ...node, hidden: hiddenNodeIds.has(node.id) || node.hidden };
        const minimum = loopMinimumSize(node.id, graph);
        const expandedSize = loopExpandedDrawnSize(node.id, graph);
        const isCollapsed = !!node.data?.collapsed;
        const width = isCollapsed ? loopCollapsedWidth(expandedSize.width) : expandedSize.width;
        return {
            ...node,
            className: `${node.className ?? ''} loop-node-wrapper`.trim(),
            width,
            height: isCollapsed ? LOOP_COLLAPSED_HEIGHT : expandedSize.height,
            zIndex: -1,
            style: {
                ...node.style,
                width,
                height: isCollapsed ? LOOP_COLLAPSED_HEIGHT : expandedSize.height,
            },
            hidden: hiddenNodeIds.has(node.id) || node.hidden,
            data: { ...node.data, resizeMinWidth: minimum.width, resizeMinHeight: minimum.height },
        };
    });
}

function useLoopTopologyHandlers<T extends Node, E extends Edge>({
    nodes,
    edges,
    setNodes,
    isActive,
    onHistoryChange,
    onTopologyError,
}: TopologyHandlerOptions<T, E>) {
    const dragStartNodes = React.useRef<T[]>([]);
    const graph = React.useMemo((): GraphLike => ({ nodes, edges }), [nodes, edges]);
    const onNodeDragStart = React.useCallback((_event: React.MouseEvent, draggedNode: Node) => {
        dragStartNodes.current = nodes.map((node) => ({ ...node }));
    }, [nodes]);
    const onNodeDragStop = React.useCallback((_event: React.MouseEvent, draggedNode: Node) => {
        if (isActive) return;
        const result = moveDraggedNode<T, E>(nodes, edges, draggedNode as T, dragStartNodes.current);
        if (result.refused) onTopologyError?.('This drop would create a cycle across a loop boundary.');
        setNodes(result.nodes);
        dragStartNodes.current = [];
        onHistoryChange?.();
    }, [edges, isActive, nodes, onHistoryChange, onTopologyError, setNodes]);
    const onNodesChange = React.useCallback((changes: NodeChange[]) => {
        const collapsedLoops = new Set(nodes
            .filter((node) => node.type === 'Loop' && node.data?.collapsed)
            .map((node) => node.id));
        // While the editor is locked only selection and measuring pass: moving or removing nodes must not.
        const visibleChanges = changes.filter((change) =>
            (change.type !== 'dimensions' || !collapsedLoops.has(change.id))
            && (!isActive || change.type === 'select' || change.type === 'dimensions'));
        setNodes((current) => applyNodeChanges(visibleChanges, current) as T[]);
    }, [isActive, nodes, setNodes]);
    const isValidConnection = React.useCallback((connection: Connection): boolean => {
        if (!connection.source || !connection.target
            || wouldCreateCycle(connection.source, connection.target, graph)) return false;
        return !edges.some((edge) => edge.target === connection.target
            && edge.targetHandle === connection.targetHandle);
    }, [edges, graph]);
    return { onNodeDragStart, onNodeDragStop, onNodesChange, isValidConnection };
}

function useLoopDeletion<T extends Node, E extends Edge>({
    nodes,
    edges,
    setNodes,
    setEdges,
    isActive,
    onHistoryChange,
    onConfirmLoopDelete,
    onEdgesRemoved,
}: UseLoopCanvasOptions<T, E>) {
    const deleteSelectedNodes = React.useCallback(async (selectedIds?: ReadonlySet<string>) => {
        if (isActive) return;
        const ids = selectedIds ?? new Set(nodes.filter((node) => node.selected).map((node) => node.id));
        // Explicitly selected edges go with the same deletion (one history entry), also when no node is selected.
        const edgeIds = selectedEdgeIds(edges);
        if (ids.size === 0 && edgeIds.size === 0) return;
        let deletedNodeIds = new Set<string>();
        const loopCount = nodes.filter((node) => ids.has(node.id) && node.type === 'Loop').length;
        const choice = loopCount ? await onConfirmLoopDelete?.(loopCount) : 'delete-members';
        if (loopCount && !choice) return;
        if (ids.size > 0) {
            const result = deleteSelectedGraph<T, E>(nodes, edges, ids, choice ?? 'delete-members');
            setNodes(result.nodes);
            setEdges(withoutEdgeIds(result.edges, edgeIds));
            deletedNodeIds = new Set(nodes.filter((node) => !result.nodes.some((kept) => kept.id === node.id)).map((node) => node.id));
        } else {
            setEdges(withoutEdgeIds(edges, edgeIds));
        }
        // Queued after the deletion above, so the reset's clean-up of the run state applies to the already reduced graph.
        const stale = targetsOfRemovedEdges(edges, edgeIds, deletedNodeIds);
        if (stale.length > 0) onEdgesRemoved?.(stale);
        window.setTimeout(() => onHistoryChange?.(), 0);
    }, [edges, isActive, nodes, onConfirmLoopDelete, onEdgesRemoved, onHistoryChange, setEdges, setNodes]);
    return { deleteSelectedNodes };
}
