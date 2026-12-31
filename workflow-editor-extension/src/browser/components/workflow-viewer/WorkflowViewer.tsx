import "reactflow/dist/base.css";
import './WorkflowViewer.css';

import React, { useRef } from 'react';
import { Box, Button } from "@mui/material";
import ReactFlow, { Controls, Node, NodeProps, Panel } from "reactflow";
import BaseNode from '../node/BaseNode';
import LoopNode from '../node/LoopNode';
import BaseEdge from '../node/BaseEdge';
import NodeDialog, { NodeDialogProps } from '../node-dialog/NodeDialog';
import { IBaseNodeData, IJobUpdate, INodeToOutputsMap, IWorkflow } from '@continuum/core';
import LockClockIcon from '@mui/icons-material/LockClock';
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew';
import StopCircleIcon from '@mui/icons-material/StopCircle';
import RunStatusIcon from './RunStatusIcon';
import HistoryGauge from './HistoryGauge';
import NodeOutputViewer from "../node-output-viewer/NodeOutputViewer";
import {
    collapsedView,
    descendants,
    enclosingLoops,
    GraphLike,
    withLoopScopedEdgeClass,
} from '../../../common/LoopTopology';
import { LOOP_COLLAPSED_HEIGHT, loopCollapsedWidth } from '../../../common/LoopPresentation';
import { loopDisplaySize } from '../../../common/LoopCanvasOperations';
import { isTerminalStatus } from '../../../common/AwaitFinalStatus';
import { buildReadOnlyNodeDialogProps, nodeHasViewableOutputs } from '../../../common/ViewerNodeActions';

const edgeTypes = {
    BaseEdge
};
const defaultEdgeOptions = {
    type: "BaseEdge"
};

export interface WorkflowViewerProps {
    /** Workflow id of the run being viewed: node outputs are read under it. */
    workflowId: string;
    workflowSnapshot: IWorkflow;
    executionStatus?: IJobUpdate["status"];
    nodeToOutputsMap: INodeToOutputsMap
    historyEventCount?: number;
    historyEventLimit?: number;
    onCancelRequest: () => void;
    onTerminateRequest: () => void;
}

export default function WorkflowViewer({ workflowId, workflowSnapshot, executionStatus, nodeToOutputsMap, historyEventCount, historyEventLimit, onCancelRequest, onTerminateRequest }: WorkflowViewerProps) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
    const [nodeDialogProps, setNodeDialogProps] = React.useState<NodeDialogProps | null>(null);
    const graph = React.useMemo((): GraphLike => ({
        nodes: workflowSnapshot.nodes,
        edges: workflowSnapshot.edges,
    }), [workflowSnapshot.nodes, workflowSnapshot.edges]);
    const scopedEdges = React.useMemo(
        () => withLoopScopedEdgeClass(workflowSnapshot.nodes, workflowSnapshot.edges),
        [workflowSnapshot.nodes, workflowSnapshot.edges],
    );
    const collapsed = React.useMemo(
        () => collapsedView(workflowSnapshot.nodes, scopedEdges),
        [workflowSnapshot.nodes, scopedEdges],
    );
    const runtimeLayoutGraph = React.useMemo((): GraphLike => ({
        nodes: workflowSnapshot.nodes,
        edges: workflowSnapshot.edges,
    }), [workflowSnapshot.nodes, workflowSnapshot.edges]);

    const openNodeSettings = React.useCallback((nodeId: string) => {
        const node = workflowSnapshot.nodes.find((n) => n.id === nodeId);
        if (!node) return;
        const readOnlyProps = buildReadOnlyNodeDialogProps(node.data as IBaseNodeData, nodeId);
        setNodeDialogProps({
            ...readOnlyProps,
            onClose: () => setNodeDialogProps(null),
        } as NodeDialogProps);
    }, [workflowSnapshot.nodes]);

    const nodeTypes = React.useMemo(() => ({
        BaseNode: (props: NodeProps) => (
            <BaseNode
                {...props}
                onOpenSettings={() => openNodeSettings(props.id)}
                onViewOutputs={nodeHasViewableOutputs(props.id, nodeToOutputsMap) ? () => setSelectedNodeId(props.id) : undefined}
            />
        ),
        Loop: (props: NodeProps) => (
            <LoopNode
                {...props}
                memberCount={descendants(props.id, graph).size}
                nestingDepth={enclosingLoops(props.id, graph).length}
                onOpenSettings={() => openNodeSettings(props.id)}
                onViewOutputs={nodeHasViewableOutputs(props.id, nodeToOutputsMap) ? () => setSelectedNodeId(props.id) : undefined}
            />
        ),
    }), [graph, nodeToOutputsMap, openNodeSettings, setSelectedNodeId]);
    const displayNodes = React.useMemo(
        () => workflowSnapshot.nodes.map((node) => {
            if (node.type !== 'Loop') {
                return { ...node, hidden: collapsed.hiddenNodeIds.has(node.id) || node.hidden };
            }
            const expandedSize = loopDisplaySize(node.id, runtimeLayoutGraph);
            const isCollapsed = !!node.data?.collapsed;
            const height = isCollapsed ? LOOP_COLLAPSED_HEIGHT : expandedSize.height;
            const width = isCollapsed ? loopCollapsedWidth(expandedSize.width) : expandedSize.width;
            return {
                ...node,
                className: `${node.className ?? ''} loop-node-wrapper`.trim(),
                width,
                height,
                zIndex: -1,
                style: { ...node.style, width, height },
                hidden: collapsed.hiddenNodeIds.has(node.id) || node.hidden,
            };
        }),
        [workflowSnapshot.nodes, collapsed.hiddenNodeIds, runtimeLayoutGraph],
    );
    // Read from the live map, so the dialog follows updates of a running workflow.
    const nodeOutputs = selectedNodeId ? nodeToOutputsMap[selectedNodeId] : undefined;

    const onNodeOutputClose = React.useCallback(()=>{
        setSelectedNodeId(null);
    }, [setSelectedNodeId]);

    const onNodeDoubleClick = React.useCallback((event: React.MouseEvent, clickedNode: Node<IBaseNodeData>) => {
        console.debug("WorkflowViewer: onNodeDoubleClick", event, clickedNode, nodeToOutputsMap);
        setSelectedNodeId(nodeToOutputsMap[clickedNode.id] ? clickedNode.id : null);
    }, [setSelectedNodeId, nodeToOutputsMap]);

    const isTerminal = isTerminalStatus(executionStatus);

    return (
        <Box
            sx={{
                display: "flex",
                flexGrow: 1,
                bgcolor: "transparent",
                p: 0,
                position: "absolute",
                m: 1,
                bottom: 0,
                left: 0,
                right: 0,
                top: 0
            }}>
            <ReactFlow
                ref={ref}
                nodes={displayNodes}
                edges={collapsed.displayEdges}
                onNodeDoubleClick={onNodeDoubleClick}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                defaultEdgeOptions={defaultEdgeOptions}
                className="workflow-editor"
                fitView>
                <Controls />
                <Panel position="top-right">
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <HistoryGauge count={historyEventCount} limit={historyEventLimit}/>
                    {executionStatus ? <RunStatusIcon status={executionStatus}/> : <LockClockIcon/>}
                    </Box>
                </Panel>
                {!isTerminal && (
                    <Panel position="bottom-center">
                        <Box sx={{ display: 'flex', gap: 1 }}>
                            <Button variant="outlined" color="warning" onClick={onCancelRequest} startIcon={<StopCircleIcon />}>Cancel</Button>
                            <Button variant="outlined" color="error" onClick={onTerminateRequest} startIcon={<PowerSettingsNewIcon />}>Terminate</Button>
                        </Box>
                    </Panel>
                )}
            </ReactFlow>
            {selectedNodeId && nodeOutputs && <NodeOutputViewer
                open={true}
                onClose={onNodeOutputClose}
                nodeOutputs={nodeOutputs}
                workflowId={workflowId}
                nodeId={selectedNodeId}
                workflowSnapshot={workflowSnapshot}
                nodeToOutputsMap={nodeToOutputsMap}/>}
            {nodeDialogProps && <NodeDialog {...nodeDialogProps} />}
        </Box>
    );

}