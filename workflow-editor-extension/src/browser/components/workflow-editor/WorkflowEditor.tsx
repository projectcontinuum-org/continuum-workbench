import { allInputsConnected } from '../../../common/NodePlayPresentation';
import { settingsDialogResetOffer } from '../../../common/PartialRunMessages';
import "reactflow/dist/base.css";
import './WorkflowEditor.css';

import React, { forwardRef, useImperativeHandle } from 'react';
import { useRef, useCallback } from 'react';
import ReactFlow, { Connection, Controls, EdgeChange, Node, Panel, addEdge, applyEdgeChanges } from 'reactflow';
import BaseEdge from '../node/BaseEdge';
import { Box, Button, ButtonGroup, IconButton, Menu, MenuItem } from '@mui/material';
import { IBaseNodeData, IRetryOptions, IWorkflow } from "@continuum/core";
import NodeDialog, { NodeDialogProps } from "../node-dialog/NodeDialog";
import ScheduleWorkflowDialog from "../schedule-workflow-dialog/ScheduleWorkflowDialog";
import WorkflowService from "../../service/WorkflowService";
import LockClockIcon from '@mui/icons-material/LockClock';
import SendIcon from '@mui/icons-material/Send';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import { LOOP_NODE_MODEL } from '../../../common/LoopTopology';
import { LoopDeleteChoice } from '../../../common/LoopCanvasOperations';
import { useLoopCanvas } from './useLoopCanvas';
import { LoopCanvasNodeProvider } from './LoopCanvasNode';
import { NodeRunProvider } from './NodeRunContext';
import { useEditorRun } from './useEditorRun';
import { useNodeAvailabilityWarning } from './useNodeAvailabilityWarning';
import UnavailableNodesBanner from './UnavailableNodesBanner';
import { NodeAvailabilityProvider } from './NodeAvailabilityContext';
import { unavailableLabelsByModel } from '../../../common/NodeAvailabilityWarning';
import RunStatusPanel from './RunStatusPanel';
import EditorOutputDialog from './EditorOutputDialog';
import WorkflowNodeDefinitionRefresher from '../../service/WorkflowNodeDefinitionRefresher';
import { runBlockedMessage, unregisteredModels } from '../../../common/NodeDefinitionRefresh';
import { fullRunBlock } from '../../../common/UnregisteredNodeBlock';
import type { PreparedNodes } from './useEditorRun';
import { isEditorLocked } from '../../../common/EditorLock';
import { withoutRunFieldsOf, withoutRunFieldsOfEdges } from '../../../common/NodeRunData';
import type { PartialRunCache } from '../../../common/PartialRunCache';
import { canRequestStop, visibleRun } from '../../../common/EditorRunState';
import { hasDeletableSelection, targetsOfAddedEdges } from '../../../common/EdgeDeletion';

const edgeTypes = {
    BaseEdge
};
const defaultEdgeOptions = {
    type: "BaseEdge"
};

export interface WorkflowEditorProps {
    workflow: IWorkflow,
    onChange: (workflow: IWorkflow)=>void,
    onContextMenu?: (event: React.MouseEvent, selectedNodeId?: string)=>void,
    onHistoryChange?: ()=>void,
    onRunSuccess?: (workflowId: string)=>void,
    /** Called with a message safe to show the user when the workflow could not be started. */
    onRunFailure?: (message: string)=>void,
    onTopologyError?: (message: string) => void,
    onConfirmLoopDelete?: (loopCount: number) => Promise<LoopDeleteChoice | undefined>,
    /** A Play was refused before any request: an earlier node has no result yet. */
    /** The platform refused to start the partial run; the message is safe to show. */
    onPlayRejected?: (message: string) => void,
    onPlayWarnings?: (warnings: string[]) => void,
    onPlayStopError?: (message: string) => void,
    /** The final status of the run could not be confirmed. */
    onRunUnconfirmed?: (message: string) => void,
    /** Results restored from the saved file; read once, when the editor mounts. */
    initialRunCache?: PartialRunCache,
    /** The results changed (a run settled or a node was reset); the owner keeps them with the saved workflow. */
    onRunCacheChange?: (cache: PartialRunCache) => void,
    /** Refreshed node definitions are about to replace the editor's nodes; lets the owner adopt them without counting them as an edit. */
    onDefinitionsRefreshed?: (nodes: IWorkflow['nodes']) => void,
}

export interface WorkflowEditorRef {
    runWorkflow: () => void;
    openNodeSettings: () => void;
    openScheduleDialog: (initialTab?: 0 | 1) => void;
    deleteSelectedNodes: () => void;
    /** Full Reset of the given nodes and everything after them (used when edges are added from outside the canvas). */
    resetNodes: (nodeIds: ReadonlyArray<string>) => void;
    /** True while a run owns the editor; edits through the widget's commands must be refused. */
    isLocked: () => boolean;
    /** Opens the output viewer of the last run for a node; no effect when it has none. */
    openNodeOutputs: (nodeId: string) => void;
    /** Whether the last run holds outputs for the node. */
    hasNodeOutputs: (nodeId: string) => boolean;
}

const WorkflowEditor = forwardRef<WorkflowEditorRef, WorkflowEditorProps>(({ workflow, onChange, onContextMenu, onHistoryChange, onRunSuccess, onRunFailure, onTopologyError, onConfirmLoopDelete, onPlayRejected, onPlayWarnings, onPlayStopError, onRunUnconfirmed, initialRunCache, onRunCacheChange, onDefinitionsRefreshed }, ref) => {
    const reactFlowRef = useRef<HTMLDivElement | null>(null);
    const workflowService = React.useMemo(() => new WorkflowService(), []);
    const [flowEdges, setFlowEdges] = React.useState(workflow.edges);
    const [flowNodes, setFlowNodes] = React.useState(workflow.nodes);
    const [isActive, _setIsActive] = React.useState(workflow.active);
    const [nodeDialogProps, setNodeDialogProps] = React.useState<NodeDialogProps | null>(null);
    const [selectedNode, setSelectedNode] = React.useState<Node<IBaseNodeData> | null>(null);
    const [scheduleMenuAnchor, setScheduleMenuAnchor] = React.useState<HTMLElement | null>(null);
    const [scheduleDialogState, setScheduleDialogState] = React.useState<{ open: boolean; initialTab: 0 | 1 }>({ open: false, initialTab: 0 });
    React.useEffect(()=>{
        if(workflow) {
            onChange({
                ...workflow,
                nodes: flowNodes,
                edges: flowEdges,
                active: isActive
            });
        }
    },[flowNodes, flowEdges, isActive])

    const onEdgesChange = useCallback((changes: EdgeChange[]) => {
        // console.log("onEdgesChange");
        setFlowEdges((edges) => applyEdgeChanges(changes, edges));
    },[setFlowEdges]);

    const onNodesDelete = useCallback(() => {
        // Record history when nodes are deleted
        onHistoryChange?.();
    }, [onHistoryChange]);

    const onEdgesDelete = useCallback(() => {
        // Record history when edges are deleted
        onHistoryChange?.();
    }, [onHistoryChange]);

    const nodesRef = useRef(flowNodes);
    nodesRef.current = flowNodes;
    const availability = useNodeAvailabilityWarning(flowNodes);
    const definitionRefresher = React.useMemo(() => new WorkflowNodeDefinitionRefresher(), []);
    /**
     * Before a run starts: every node's definition must be current. One failed lookup refuses the start and nothing is
     * applied; on success the refreshed nodes replace the editor's (without counting as a user edit by themselves).
     */
    const refreshForRun = React.useCallback(async (): Promise<PreparedNodes | { error: string }> => {
        // Warning only: the availability check runs alongside and never delays or blocks the run.
        availability.checkNow();
        const result = await definitionRefresher.refresh(nodesRef.current, 'all-or-nothing');
        if (!result.ok) {
            return { error: runBlockedMessage(result.failures) };
        }
        if (result.changed) {
            onDefinitionsRefreshed?.(result.nodes as IWorkflow['nodes']);
            setFlowNodes(result.nodes as typeof flowNodes);
        }
        return { nodes: result.nodes as IWorkflow['nodes'], unregistered: unregisteredModels(result.failures) };
    }, [definitionRefresher, onDefinitionsRefreshed, availability.checkNow]);

    const editorRun = useEditorRun({
        prepareNodes: refreshForRun,
        nodes: flowNodes,
        edges: flowEdges,
        workflowMeta: { version: workflow.version, name: workflow.name },
        onPlayRejected, onPlayWarnings, onPlayStopError, onRunUnconfirmed,
        initialCache: initialRunCache, onCacheChange: onRunCacheChange,
        onScopeReset: (nodeIds) => {
            setFlowNodes((nodes) => withoutRunFieldsOf(nodes, nodeIds) as typeof nodes);
            setFlowEdges((edges) => withoutRunFieldsOfEdges(edges, nodeIds) as typeof edges);
        },
    });
    const isLocked = isEditorLocked({ activeWorkflow: isActive, runState: editorRun.runState });
    const nodeRun = React.useMemo(() => ({
        isLocked,
        play: (nodeId: string) => { void editorRun.playNode(nodeId); },
        hasOutputs: editorRun.hasOutputs,
        openOutputs: editorRun.openOutputs,
        canReset: editorRun.canReset,
        reset: editorRun.resetNode,
        inputsConnected: (nodeId: string) => allInputsConnected(nodeId, flowNodes, flowEdges),
    }), [flowNodes, flowEdges, isLocked, editorRun.playNode, editorRun.hasOutputs, editorRun.openOutputs, editorRun.canReset, editorRun.resetNode]);
    // The offline icon of a node reuses the banner's availability result; no extra request.
    const nodeAvailability = React.useMemo(() => {
        const labels = unavailableLabelsByModel(availability.entries);
        const modelById = new Map(flowNodes.map((n) => [n.id, n.data?.nodeModel as string | undefined]));
        return (nodeId: string) => {
            const model = modelById.get(nodeId);
            return model === undefined ? undefined : labels.get(model);
        };
    }, [availability.entries, flowNodes]);
    const isLockedRef = useRef(isLocked);
    isLockedRef.current = isLocked;
    const shownRun = visibleRun(editorRun.runState);

    const onRun = React.useCallback(async () => {
        if (isLockedRef.current) return;
        const prepared = await refreshForRun();
        if ('error' in prepared) {
            onRunFailure?.(prepared.error);
            return;
        }
        // The platform cannot run a node type that is not registered and would wait for it: refuse the start.
        const unregisteredBlock = fullRunBlock(prepared.nodes, prepared.unregistered);
        if (unregisteredBlock) {
            onRunFailure?.(unregisteredBlock);
            return;
        }
        let workflowId: string;
        try {
            const response = await workflowService.activateWorkflow({
                version: workflow.version,
                name: workflow.name,
                active: true,
                edges: flowEdges,
                nodes: prepared.nodes as typeof flowNodes,
            });
            workflowId = response.workflowId;
        } catch (error) {
            // The start failed. Say so, with the reason: showing "started successfully" would point at a run that
            // does not exist. The callback is separate from onRunSuccess so the widget can use its notification channel.
            console.error(error);
            onRunFailure?.(error instanceof Error ? error.message : String(error));
            return;
        }
        onRunSuccess?.(workflowId);
    }, [flowEdges, refreshForRun, onRunSuccess, onRunFailure]);

    const onOpenScheduleMenu = React.useCallback((event: React.MouseEvent<HTMLElement>) => {
        setScheduleMenuAnchor(event.currentTarget);
    }, []);

    const onCloseScheduleMenu = React.useCallback(() => {
        setScheduleMenuAnchor(null);
    }, []);

    const openScheduleDialog = React.useCallback((initialTab: 0 | 1 = 0) => {
        setScheduleMenuAnchor(null);
        setScheduleDialogState({ open: true, initialTab });
    }, []);

    const onScheduleDialogClose = React.useCallback(() => {
        setScheduleDialogState(s => ({ ...s, open: false }));
    }, []);

    const onNodeDialogClose = React.useCallback(()=>{
        setNodeDialogProps(null);
    }, [setNodeDialogProps]);

    const onNodeDialogSaved = React.useCallback((properties: any, retryOptions?: IRetryOptions)=>{
        setNodeDialogProps(null);
        if(selectedNode) {
            const isLoop = selectedNode.data?.nodeModel === LOOP_NODE_MODEL;
            setFlowNodes((nodes) => nodes.map((node) => {
                if (node.id !== selectedNode.id) {
                    return node;
                }
                return {
                    ...node,
                    data: {
                        ...node.data,
                        properties,
                        ...(!isLoop ? { retryOptions } : {}),
                    },
                };
            }));
        }
    }, [selectedNode]);

    // The last known results (live run merged with the restored cache) are sent to the server for the loop condition's variable picker.
    const outputsPreviewRef = useRef(editorRun.outputsPreview);
    outputsPreviewRef.current = editorRun.outputsPreview;

    const openNodeSettings = React.useCallback((nodeId?: string) => {
        const selected = nodeId
            ? flowNodes.find((node) => node.id === nodeId)
            : flowNodes.find(n => n.selected);
        if (selected) {
            // Detect loop node for dialog behaviour.
            const isLoop = selected.data?.nodeModel === LOOP_NODE_MODEL;
            setNodeDialogProps({
                open: true,
                onClose: onNodeDialogClose,
                onSave: onNodeDialogSaved,
                initialData: selected.data.properties || {},
                dataSchema: selected.data.propertiesSchema || {},
                uiSchema: selected.data.propertiesUISchema || {},
                initialRetryOptions: selected.data.retryOptions || {},
                isLoop,
                validationWorkflow: { ...workflow, nodes: flowNodes, edges: flowEdges },
                validationNodeId: selected.id,
                flowVariableOutputs: isLoop ? outputsPreviewRef.current?.nodeToOutputsMap as never : undefined,
            });
            setSelectedNode(selected);
        }
    }, [flowNodes, flowEdges, workflow, onNodeDialogClose, onNodeDialogSaved]);

    // A node that holds a result (the state in which its header offers Reset) cannot be edited until it is reset.
    const nodeHoldsResult = nodeDialogProps?.validationNodeId !== undefined && editorRun.canReset(nodeDialogProps.validationNodeId);

    const onNodeConnect = useCallback((connection: Connection) => {
        const stale = targetsOfAddedEdges([connection], flowEdges, new Set(flowNodes.map((node) => node.id)));
        setFlowEdges((edges) => addEdge(connection, edges));
        // The reset's clean-up is queued after the new edge, so it applies to the graph that includes it.
        if (stale.length > 0) editorRun.resetNodes(stale);
        // Record history when edge is added
        onHistoryChange?.();
    },[setFlowEdges, onHistoryChange, flowEdges, flowNodes, editorRun.resetNodes]);

    // "Reset node" in the dialog is the node's own Reset; the dialog stays open and turns editable once the result is gone.
    const resetOffer = settingsDialogResetOffer({ isLocked, holdsResult: nodeHoldsResult });
    const resetDialogNode = useCallback(() => {
        if (nodeDialogProps?.validationNodeId !== undefined) editorRun.resetNode(nodeDialogProps.validationNodeId);
    }, [nodeDialogProps?.validationNodeId, editorRun.resetNode]);

    const loopCanvas = useLoopCanvas({
        nodes: flowNodes,
        edges: flowEdges,
        setNodes: setFlowNodes,
        setEdges: setFlowEdges,
        isActive: isLocked,
        runState: editorRun.displayState,
        onHistoryChange,
        onTopologyError,
        onConfirmLoopDelete,
        onEdgesRemoved: editorRun.resetNodes,
        onOpenSettings: openNodeSettings,
    });

    // Expose methods via ref
    useImperativeHandle(ref, () => ({
        runWorkflow: onRun,
        openNodeSettings,
        openScheduleDialog,
        deleteSelectedNodes: () => { void loopCanvas.deleteSelectedNodes(); },
        resetNodes: editorRun.resetNodes,
        isLocked: () => isLockedRef.current,
        openNodeOutputs: editorRun.openOutputs,
        hasNodeOutputs: editorRun.hasOutputs,
    }), [editorRun.hasOutputs, editorRun.openOutputs, editorRun.resetNodes, loopCanvas.deleteSelectedNodes, onRun, openNodeSettings, openScheduleDialog]);

    const onNodeClick = React.useCallback((event: React.MouseEvent, clickedNode: Node<IBaseNodeData>) => {
        if (event.detail === 2) {
            openNodeSettings(clickedNode.id);
        }
    }, [openNodeSettings]);

    const onNodeContextMenu = React.useCallback((event: React.MouseEvent, node: Node<IBaseNodeData>) => {
        // Select the node that was right-clicked
        setFlowNodes((nodes) => nodes.map((n) => ({
            ...n,
            selected: n.id === node.id
        })));
        // Then trigger the context menu with the selected node id
        onContextMenu?.(event, node.id);
    }, [setFlowNodes, onContextMenu]);

    const onPaneContextMenu = React.useCallback((event: React.MouseEvent | MouseEvent) => {
        // Right-click on empty canvas - no node selected
        onContextMenu?.(event as React.MouseEvent, undefined);
    }, [onContextMenu]);

    const onCanvasKeyDown = React.useCallback((event: React.KeyboardEvent) => {
        const target = event.target as HTMLElement;
        if (isLocked || nodeDialogProps || (event.key !== 'Backspace' && event.key !== 'Delete')
            || target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) {
            return;
        }
        if (!hasDeletableSelection(flowNodes, flowEdges)) return;
        event.preventDefault();
        event.stopPropagation();
        void loopCanvas.deleteSelectedNodes();
    }, [flowNodes, flowEdges, isLocked, loopCanvas.deleteSelectedNodes, nodeDialogProps]);

    return (
        <Box
            onKeyDown={onCanvasKeyDown}
            sx={{
                display: "flex",
                // Column: the unavailable-nodes banner is an in-flow strip above the canvas, so it can never
                // cover the top-right run controls that live inside the canvas.
                flexDirection: "column",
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
            <UnavailableNodesBanner entries={availability.entries} onRefresh={availability.checkNow} checking={availability.checking} checkFailed={availability.checkFailed}/>
            <LoopCanvasNodeProvider value={loopCanvas.nodeContext}>
            <NodeRunProvider value={nodeRun}>
            <NodeAvailabilityProvider value={nodeAvailability}>
            <Box sx={{ flex: "1 1 0", minHeight: 0, position: "relative" }}>
            <ReactFlow
                ref={reactFlowRef}
                    nodes={loopCanvas.displayNodes}
                    edges={loopCanvas.displayEdges}
                    onNodesChange={!isActive ? loopCanvas.onNodesChange : undefined}
                    onNodeClick={onNodeClick}
                onNodeContextMenu={onNodeContextMenu}
                    onNodeDragStart={loopCanvas.onNodeDragStart}
                onPaneContextMenu={onPaneContextMenu}
                    onNodeDragStop={loopCanvas.onNodeDragStop}
                onNodesDelete={onNodesDelete}
                onEdgesDelete={onEdgesDelete}
                onEdgesChange={!isLocked ? onEdgesChange : undefined}
                onConnect={!isLocked ? onNodeConnect: undefined}
                nodesDraggable={!isLocked}
                nodesConnectable={!isLocked}
                isValidConnection={loopCanvas.isValidConnection}
                nodeTypes={loopCanvas.nodeTypes}
                edgeTypes={edgeTypes}
                defaultEdgeOptions={defaultEdgeOptions}
                className="workflow-editor"
                // Deletion is handled here so a Loop's members can be kept or removed first.
                panActivationKeyCode={nodeDialogProps ? null : 'Space'}
                deleteKeyCode={null}
                fitView>
                <Controls />
                <Panel position="bottom-center">
                    <ButtonGroup variant="contained">
                        <Button data-testid="run-workflow-button" disabled={isLocked} onClick={onRun} endIcon={<SendIcon />}>Run</Button>
                        <Button
                            size="small"
                            aria-label="schedule workflow options"
                            aria-haspopup="menu"
                            onClick={onOpenScheduleMenu}
                            sx={{ px: 0.5 }}>
                            <ArrowDropDownIcon />
                        </Button>
                    </ButtonGroup>
                    <Menu
                        anchorEl={scheduleMenuAnchor}
                        open={Boolean(scheduleMenuAnchor)}
                        onClose={onCloseScheduleMenu}
                        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
                        transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
                        <MenuItem onClick={() => openScheduleDialog(0)}>Schedule Workflow...</MenuItem>
                        <MenuItem onClick={() => openScheduleDialog(1)}>Manage Schedules...</MenuItem>
                    </Menu>
                </Panel>
                {isLocked && <Panel position="top-right">
                    {shownRun?.kind === 'running' || editorRun.runState.kind === 'starting'
                        ? <RunStatusPanel
                            status={shownRun?.kind === 'running' ? shownRun.status : 'PENDING'}
                            canStop={canRequestStop(editorRun.runState)}
                            unconfirmed={shownRun?.kind === 'running' && shownRun.unconfirmed}
                            onStop={editorRun.stop}
                            onTerminate={editorRun.terminate}
                            onUnlock={editorRun.unlock}/>
                        : <IconButton aria-label="delete">
                            <LockClockIcon />
                        </IconButton>}
                </Panel>}
            </ReactFlow>
            </Box>
            </NodeAvailabilityProvider>
            </NodeRunProvider>
            </LoopCanvasNodeProvider>
            {nodeDialogProps && <NodeDialog
                {...nodeDialogProps!!}
                onSave={onNodeDialogSaved}
                onClose={onNodeDialogClose}
                readOnly={isLocked || nodeHoldsResult}
                readOnlyNotice={resetOffer.notice}
                onResetNode={resetOffer.canReset ? resetDialogNode : undefined}/>}
            <EditorOutputDialog
                nodeId={editorRun.outputsNodeId}
                source={editorRun.outputsPreview}
                workflow={{ ...workflow, nodes: flowNodes, edges: flowEdges }}
                onClose={editorRun.closeOutputs}/>
            {scheduleDialogState.open && <ScheduleWorkflowDialog
                open={scheduleDialogState.open}
                workflowName={workflow.name}
                workflowVersion={workflow.version}
                nodes={flowNodes}
                edges={flowEdges}
                initialTab={scheduleDialogState.initialTab}
                onClose={onScheduleDialogClose}/>}
        </Box>
    );
});

export default WorkflowEditor;
