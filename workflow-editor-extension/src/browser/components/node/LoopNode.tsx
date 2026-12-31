/**
 * Loop node component — renders a Loop box on the React Flow canvas.
 *
 * Displays: dashed rounded box with a header (title, condition summary, status),
 * progress indicator and status badge; members render inside via React Flow's nested node model.
 */

import * as React from "react";
import { Handle, NodeProps, NodeResizer, Position, useUpdateNodeInternals } from "reactflow";
import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import { alpha } from '@mui/material/styles';
import { IBaseNodeData, NodeStatus } from "@continuum/core";
import CircularProgress from '@mui/material/CircularProgress';
import LoopIcon from '@mui/icons-material/Loop';
import FullscreenIcon from '@mui/icons-material/Fullscreen';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { isNodeWorking, NodeStatusBadge } from './NodeStatusPresentation';
import { displayedNodeStatus, nodeStatusClass, nodeStatusPresentation } from '../../../common/ExecutionStatusPresentation';
import {
    conditionShortFormat,
    loopConditionChipText,
    loopIterationCountLabel,
    loopMemberCountLabel,
    loopNestingPresentation,
    loopNodeProgressMessage,
} from '../../../common/LoopPresentation';
import { fitsBuilder, parseCondition, DEFAULT_LOOP_CONDITION } from '../../../common/LoopConditionQuery';
import { collapsedLoopHandleId } from '../../../common/LoopTopology';
import { LOOP_FILL_ALPHA } from '../../../common/LoopTint';
import '@reactflow/node-resizer/dist/style.css';
import './LoopNode.css';
import { useLoopTint } from './useLoopTint';
import NodeRunActions from './NodeRunActions';
import NodeOfflineIcon from './NodeOfflineIcon';

const CONDITION_MAX_LENGTH = 36;

interface LoopNodeCanvasData extends IBaseNodeData {
    collapsed?: boolean;
    resizeMinWidth?: number;
    resizeMinHeight?: number;
}

interface LoopNodeProps extends NodeProps {
    onToggleCollapse?: () => void;
    onResizeLoop?: (nodeId: string, width: number, height: number) => void;
    onResizeCommit?: () => void;
    onOpenSettings?: () => void;
    /** Set by the run viewer to show a View-outputs button; absent in the editor, whose outputs button is in NodeRunActions. */
    onViewOutputs?: () => void;
    memberCount?: number;
    nestingDepth?: number;
}

function LoopNode({
    id,
    data,
    selected,
    onToggleCollapse,
    onResizeLoop,
    onResizeCommit,
    onOpenSettings,
    onViewOutputs,
    memberCount = 0,
    nestingDepth = 0,
}: LoopNodeProps) {
    const nodeData = data as unknown as LoopNodeCanvasData;
    const collapsed = nodeData.collapsed ?? false;
    const conditionText = (nodeData.properties?.condition as string) ?? DEFAULT_LOOP_CONDITION;
    const status = displayedNodeStatus(nodeData.status) ?? NodeStatus.CONFIGURED;
    const statusPresentation = nodeStatusPresentation(status);
    const fits = fitsBuilder(conditionText);
    const parsed = fits ? parseCondition(conditionText) : null;
    const shortCondition = parsed ? conditionShortFormat(parsed) : conditionText;
    const conditionLabel = loopConditionChipText(shortCondition ?? conditionText, CONDITION_MAX_LENGTH);
    const maxIterations = nodeData.properties?.maxIterations;
    const hasMaxIterations = typeof maxIterations === 'number' && Number.isFinite(maxIterations);
    const iterationCountLabel = loopIterationCountLabel(
        nodeData.iterationCount,
        nodeData.maxIterations,
    );
    const progressMessage = loopNodeProgressMessage(
        status,
        nodeData.nodeProgress?.message,
    );
    const isWorking = isNodeWorking(status);
    const progressPct = nodeData.nodeProgress?.progressPercentage;
    const hasCelOnlyCondition = conditionText.trim().length > 0
        && !fits
        && conditionText !== DEFAULT_LOOP_CONDITION
        && !parsed;
    const borderColor = status === NodeStatus.CONFIGURED ? 'secondary.main' : statusPresentation.color;
    const nestingPresentation = loopNestingPresentation(nestingDepth);
    const tint = useLoopTint(nestingPresentation.level);
    const updateNodeInternals = useUpdateNodeInternals();
    const handleResize = React.useCallback((_event: unknown, size: { width: number; height: number }) => {
        onResizeLoop?.(id, size.width, size.height);
    }, [id, onResizeLoop]);
    const handleResizeEnd = React.useCallback((_event: unknown, size: { width: number; height: number }) => {
        onResizeLoop?.(id, size.width, size.height);
        onResizeCommit?.();
    }, [id, onResizeCommit, onResizeLoop]);

    // Header items drop in order as the box narrows: 1 condition, 2 max, 3 "LOOP" label.
    const headerRef = React.useRef<HTMLDivElement>(null);
    const identityRef = React.useRef<HTMLDivElement>(null);
    const [headerLevel, setHeaderLevel] = React.useState(0);
    const [headerTick, setHeaderTick] = React.useState(0);
    React.useEffect(() => {
        const header = headerRef.current;
        if (!header || typeof ResizeObserver === 'undefined') return;
        let lastWidth = header.clientWidth;
        const observer = new ResizeObserver(() => {
            if (header.clientWidth === lastWidth) return;
            lastWidth = header.clientWidth;
                setHeaderLevel(0);
            setHeaderTick((tick) => tick + 1);
        });
        observer.observe(header);
        return () => observer.disconnect();
    }, []);
    React.useLayoutEffect(() => {
        const identity = identityRef.current;
        if (identity && identity.scrollWidth > identity.clientWidth + 1 && headerLevel < 3) {
            setHeaderLevel(headerLevel + 1);
        }
    });
    React.useLayoutEffect(() => {
        setHeaderLevel(0);
        setHeaderTick((tick) => tick + 1);
    }, [conditionLabel, maxIterations, status, collapsed, nodeData.iterationCount, nodeData.maxIterations, id]);

    React.useLayoutEffect(() => {
        if (collapsed) updateNodeInternals(id);
    }, [collapsed, id, updateNodeInternals]);

    return (
        <>
        <Box component="span" data-testid={`loop-resize-controls-${id}`} sx={{ display: 'contents' }}>
        <NodeResizer
            isVisible={!!selected && !!onResizeLoop && !collapsed}
            minWidth={nodeData.resizeMinWidth ?? 240}
            minHeight={nodeData.resizeMinHeight ?? 120}
            handleClassName="loop-resize-handle"
            lineClassName="loop-resize-line"
            onResize={handleResize}
            onResizeEnd={handleResizeEnd}
        />
        </Box>
        <Box
            data-testid={`loop-node-${id}`}
            className={`loop-node-body loop-nesting-depth-${nestingPresentation.level} ${nodeStatusClass(status)}${collapsed ? ' loop-node-collapsed' : ''}`}
            sx={{
                width: '100%',
                height: '100%',
                minHeight: collapsed ? 0 : 120,
                boxSizing: 'border-box',
                '--loop-border-width': `${nestingPresentation.borderWidth}px`,
                borderStyle: 'dashed',
                borderWidth: 'var(--loop-border-width)',
                borderColor: (theme) => status === NodeStatus.CONFIGURED
                    ? alpha(theme.palette.secondary.main, nestingPresentation.borderOpacity)
                    : borderColor,
                borderRadius: 2,
                backgroundColor: alpha(tint, LOOP_FILL_ALPHA),
                position: 'relative',
            }}
        >
            {collapsed && <CollapsedEdgeAnchors />}
            <Box className="loop-node-header" ref={headerRef} data-header-tick={headerTick}>
                <Box className="loop-node-identity" ref={identityRef}>
                    <LoopIcon className="loop-node-icon" />
                    {headerLevel < 3 && <Typography className="loop-node-kind">LOOP</Typography>}
                    <Typography className="loop-node-id" title={`Loop node ID: ${id}`}>
                        #{id}
                    </Typography>
                    {headerLevel < 1 && (
                    <Tooltip title={`while ${conditionText}`} placement="top">
                        <Box className="loop-condition-chip">
                            <Typography className="loop-condition-text">{conditionLabel}</Typography>
                        </Box>
                    </Tooltip>
                    )}
                    {hasMaxIterations && headerLevel < 2 && (
                        <Typography className="loop-maximum">· max {maxIterations}</Typography>
                    )}
                    {hasCelOnlyCondition && headerLevel < 1 && (
                        <Tooltip title="This condition uses CEL features the builder cannot show">
                            <Box
                                className="loop-cel-warning"
                                aria-label="CEL-only expression"
                                data-testid="loop-cel-only-badge">
                                <WarningAmberRoundedIcon fontSize="small" />
                                <Typography component="span">CEL-only expression</Typography>
                            </Box>
                        </Tooltip>
                    )}
                </Box>
                <Box className="loop-node-actions">
                    {onViewOutputs && (
                        <Tooltip title="View outputs" disableInteractive>
                            <IconButton
                                size="small"
                                className="nodrag nopan node-view-outputs-button"
                                aria-label="View outputs"
                                data-testid={`node-outputs-button-${id}`}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onViewOutputs();
                                }}
                                onDoubleClick={(event) => event.stopPropagation()}
                            >
                                <TableChartOutlinedIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    )}
                    <NodeRunActions nodeId={id} isLoop />
                    <NodeOfflineIcon nodeId={id} />
                    {isWorking && (
                        <CircularProgress
                            size={18}
                            variant={progressPct == null ? 'indeterminate' : 'determinate'}
                            value={progressPct}
                            sx={{ color: statusPresentation.color }}
                        />
                    )}
                    {!isWorking && status !== NodeStatus.CONFIGURED && (
                        <Box className="loop-node-status" sx={{ color: statusPresentation.color }} title={progressMessage ?? undefined}>
                            <NodeStatusBadge status={status} />
                            <Typography variant="caption">
                                {statusPresentation.label}
                                {iterationCountLabel && (
                                    <> (<span data-testid="loop-iteration-count">{iterationCountLabel}</span>)</>
                                )}
                            </Typography>
                        </Box>
                    )}
                    {onToggleCollapse && (
                        <Tooltip title={collapsed ? 'Expand loop' : 'Collapse loop'}>
                            <IconButton
                                size="small"
                                className="nodrag nopan loop-collapse-header-button loop-collapse-icon-button"
                                aria-label={collapsed ? 'Expand loop' : 'Collapse loop'}
                                aria-expanded={!collapsed}
                                data-testid="loop-collapse-toggle"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onToggleCollapse();
                                }}>
                                {collapsed ? <FullscreenIcon fontSize="small" /> : <FullscreenExitIcon fontSize="small" />}
                            </IconButton>
                        </Tooltip>
                    )}
                    {onOpenSettings && (
                        <Tooltip title="Loop settings">
                            <IconButton
                                size="small"
                                className="nodrag nopan loop-settings-button"
                                aria-label="Open loop settings"
                                data-testid="loop-settings-button"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onOpenSettings();
                                }}>
                                <SettingsOutlinedIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    )}
                </Box>
            </Box>
            {collapsed ? (
                <Box className="loop-collapsed-body">
                    <Typography className="loop-member-count">
                        {loopMemberCountLabel(memberCount)}
                    </Typography>
                    {isWorking && iterationCountLabel && (
                        <Typography
                            className="loop-iteration-count"
                            data-testid="loop-iteration-count"
                            variant="caption">
                            {iterationCountLabel}
                        </Typography>
                    )}
                    {progressMessage && !isWorking && (
                        <Typography className="loop-progress-message" title={progressMessage}>
                            {progressMessage}
                        </Typography>
                    )}
                </Box>
            ) : (
                <>
                    {isWorking && iterationCountLabel && (
                        <Typography
                            className="loop-iteration-count"
                            data-testid="loop-iteration-count"
                            variant="caption">
                            {iterationCountLabel}
                        </Typography>
                    )}
                    {progressMessage && (
                        <Typography className="loop-progress-message" title={progressMessage}>
                            {progressMessage}
                        </Typography>
                    )}
                </>
            )}
        </Box>
        </>
    );
}

function CollapsedEdgeAnchors() {
    const anchorStyle: React.CSSProperties = {
        width: 1,
        height: 1,
        minWidth: 1,
        minHeight: 1,
        padding: 0,
        border: 0,
        opacity: 0,
        pointerEvents: 'none',
        position: 'absolute',
        top: '50%',
        margin: 0,
        transform: 'translate(-50%, -50%)',
    };
    return (
        <>
            <Handle
                id={collapsedLoopHandleId('source', 'left')}
                type="source"
                position={Position.Left}
                isConnectable={false}
                className="loop-edge-anchor"
                style={{ ...anchorStyle, left: 0, right: 'auto' }}
            />
            <Handle
                id={collapsedLoopHandleId('source', 'right')}
                type="source"
                position={Position.Right}
                isConnectable={false}
                className="loop-edge-anchor"
                style={{ ...anchorStyle, left: 'auto', right: 0 }}
            />
            <Handle
                id={collapsedLoopHandleId('target', 'left')}
                type="target"
                position={Position.Left}
                isConnectable={false}
                className="loop-edge-anchor"
                style={{ ...anchorStyle, left: 0, right: 'auto' }}
            />
            <Handle
                id={collapsedLoopHandleId('target', 'right')}
                type="target"
                position={Position.Right}
                isConnectable={false}
                className="loop-edge-anchor"
                style={{ ...anchorStyle, left: 'auto', right: 0 }}
            />
        </>
    );
}

export default LoopNode;
