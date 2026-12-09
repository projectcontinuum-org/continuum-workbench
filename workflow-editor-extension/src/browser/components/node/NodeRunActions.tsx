import * as React from 'react';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import { useNodeRun } from '../workflow-editor/NodeRunContext';
import { useLoopMembership } from '../../hooks/useLoopMembership';
import { playTooltip } from '../../../common/NodePlayPresentation';
import './NodeRunActions.css';

interface NodeRunActionsProps {
    nodeId: string;
    isLoop?: boolean;
}

interface RunButtonProps {
    testId: string;
    label: string;
    disabled?: boolean;
    onPress: () => void;
    children: React.ReactNode;
}

/** A small icon button that must neither drag, pan, select nor open the node's settings. */
function RunButton({ testId, label, disabled, onPress, children }: RunButtonProps) {
    return (
        <Tooltip title={label} disableInteractive>
            <span className="node-run-action-wrapper">
                <IconButton
                    size="small"
                    className="nodrag nopan node-run-action"
                    aria-label={label}
                    data-testid={testId}
                    disabled={disabled}
                    onClick={(event) => { event.stopPropagation(); onPress(); }}
                    onDoubleClick={(event) => event.stopPropagation()}>
                    {children}
                </IconButton>
            </span>
        </Tooltip>
    );
}

/** View outputs and one Play/Reset toggle for one node: Reset while the node holds a result, Play otherwise; renders nothing outside the editor. */
export default function NodeRunActions({ nodeId, isLoop = false }: NodeRunActionsProps) {
    const run = useNodeRun();
    const isLoopMember = useLoopMembership(nodeId) !== null;
    if (!run) return null;
    const playLabel = playTooltip({ isLoop, isLoopMember, isLocked: run.isLocked });
    return (
        <span className="node-run-actions">
            {run.hasOutputs(nodeId) && (
                <RunButton testId={`node-outputs-button-${nodeId}`} label="View outputs" onPress={() => run.openOutputs(nodeId)}>
                    <TableChartOutlinedIcon fontSize="small" />
                </RunButton>
            )}
            {run.canReset(nodeId) ? (
                <RunButton testId={`node-reset-button-${nodeId}`} label="Reset: discard this result and everything after it" onPress={() => run.reset(nodeId)}>
                    <RestartAltIcon fontSize="small" />
                </RunButton>
            ) : run.inputsConnected(nodeId) && (
                <RunButton testId={`node-play-button-${nodeId}`} label={playLabel} disabled={run.isLocked} onPress={() => run.play(nodeId)}>
                    <PlayArrowIcon fontSize="small" />
                </RunButton>
            )}
        </span>
    );
}
