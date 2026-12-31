import * as React from "react";
import { Handle, NodeProps, Position } from "reactflow";
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import LoopIcon from '@mui/icons-material/Loop';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import { IBaseNodeData, NodeStatus, StageStatus } from "@continuum/core";
import "./BaseNode.css";
import { Box, CircularProgress, Grid, IconButton, Step, StepLabel, Stepper, Tooltip, Typography } from "@mui/material";
import { isNodeWorking, NodeStatusBadge, nodeStatusColor, nodeStatusLabel } from "./NodeStatusPresentation";
import { displayedNodeStatus, nodeStatusClass } from "../../../common/ExecutionStatusPresentation";
import { useMUIThemeStore } from "../../store/MUIThemeStore";
import { mirage } from 'ldrs'
import DynamicIcon from "../utils/DynamicIcon";
import { useLoopMembership } from "../../hooks/useLoopMembership";
import { useLoopTint } from "./useLoopTint";
import NodeRunActions from "./NodeRunActions";
import NodeOfflineIcon from "./NodeOfflineIcon";
import { useNodeRun } from "../workflow-editor/NodeRunContext";

mirage.register()

const formatDuration = (ms?: number): string | null => {
    if (!ms) return null;

    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}d`;
    if (hours > 0) return `${hours}h`;
    if (minutes > 0) return `${minutes}m`;
    if (seconds > 0) return `${seconds}s`;
    return `${ms}ms`;
};

const getStepIcon = (status: StageStatus) => {
    switch (status) {
        case StageStatus.COMPLETED:
            return <CheckCircleIcon color="success" fontSize="small" />;
        case StageStatus.IN_PROGRESS:
            return <HourglassEmptyIcon color="info" fontSize="small" />;
        case StageStatus.FAILED:
            return <CancelIcon color="error" fontSize="small" />;
        case StageStatus.SKIPPED:
            return <SkipNextIcon color="disabled" fontSize="small" />;
        case StageStatus.PENDING:
        default:
            return <RadioButtonUncheckedIcon color="disabled" fontSize="small" />;
    }
};

export interface BaseNodeProps extends NodeProps<IBaseNodeData> {
  /** Set by the editor canvas and the run viewer to show a settings button; absent otherwise. */
  onOpenSettings?: () => void;
  /** Set by the run viewer to show a View-outputs button; absent in the editor, whose outputs button is in NodeRunActions. */
  onViewOutputs?: () => void;
}

export default function BaseNode(props: BaseNodeProps) {
    const [theme] = useMUIThemeStore((state)=>([state.theme]))
    const loopMembership = useLoopMembership(props.id);
    const status = displayedNodeStatus(props.data.status);
    const hasRunControls = useNodeRun() !== undefined;
    const hasHeader = Boolean(loopMembership || props.onOpenSettings || props.onViewOutputs || hasRunControls);
    const memberTint = useLoopTint(loopMembership?.nestingDepth ?? 0);

    return (
      <Grid
        container
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        style={loopMembership ? { ['--loop-member-tint' as string]: memberTint } : undefined}
        className={[
          "node-body",
          nodeStatusClass(status),
          loopMembership ? "loop-member" : null,
        ].filter(Boolean).join(" ")}
        position="relative"
      >
        <Grid
          container
          direction="column"
          justifyContent="space-around"
          alignItems="flex-start"
          sx={{
            height: "100%",
            width: "10px",
          }}
        >
          {props.data.inputs &&
            Object.entries(props.data.inputs).map(([portId]) => (
              <Handle
                key={portId}
                id={portId}
                type="target"
                position={Position.Left}
              />
            ))}
        </Grid>
        <Grid className="node-content">
          <Box className="inner">
          {hasHeader && (
          <Box className="node-header" data-testid={`node-header-${props.id}`}>
            <Box className="node-header-lead">
              <Typography className="node-header-id" title={`Node ID: ${props.id}`}>
                #{props.id}
              </Typography>
        {loopMembership && (
          <Box className="loop-member-badge">
            <LoopIcon
              className="loop-member-icon"
              fontSize="small"
              data-testid={`loop-icon-${props.id}`}
            />
            <Typography 
              className="loop-member-id"
              variant="caption"
              title={`Parent loop: #${loopMembership.parentLoopId}`}
            >
              #{loopMembership.parentLoopId}
            </Typography>
          </Box>
        )}
            </Box>
            <Box className="node-header-controls" role="toolbar" aria-label="Node controls">
        <NodeRunActions nodeId={props.id} />
        <NodeOfflineIcon nodeId={props.id} />
        {props.onViewOutputs && (
          <Tooltip title="View outputs" disableInteractive>
            <IconButton
              size="small"
              className="nodrag nopan node-view-outputs-button"
              aria-label="View outputs"
              data-testid={`node-outputs-button-${props.id}`}
              onClick={(event) => {
                event.stopPropagation();
                props.onViewOutputs?.();
              }}
              onDoubleClick={(event) => event.stopPropagation()}
            >
              <TableChartOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        {props.onOpenSettings && (
          <Tooltip title="Node settings" disableInteractive>
            <IconButton
              size="small"
              className="nodrag nopan node-settings-button"
              aria-label="Open node settings"
              data-testid={`node-settings-button-${props.id}`}
              onClick={(event) => {
                event.stopPropagation();
                props.onOpenSettings?.();
              }}
              onDoubleClick={(event) => event.stopPropagation()}
            >
              <SettingsOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
            </Box>
          </Box>
          )}
            <Box className="body">
              {props.data.icon && (
                <DynamicIcon icon={props.data.icon} fontSize="large" />
              )}
              <Box className="text">
                <Typography variant="h6">{props.data.title}</Typography>
                {props.data.subTitle && (
                  <Tooltip title={props.data.subTitle} placement="top" disableInteractive>
                    <Typography className="subline" variant="body2">
                      {props.data.subTitle}
                    </Typography>
                  </Tooltip>
                )}
                {!hasHeader && (
                  <Typography variant="caption" sx={{ display: 'block', color: 'text.disabled', fontSize: '0.65rem' }}>
                    #{props.id}
                  </Typography>
                )}
                {status && (
                  <Typography
                    variant="caption"
                    sx={{ display: 'block', color: nodeStatusColor(status), fontWeight: 500 }}
                  >
                    {nodeStatusLabel(status)}
                  </Typography>
                )}
                {props.data.nodeProgress?.totalDurationMs && (
                  <Typography variant="caption" sx={{ display: 'block', color: 'text.disabled', fontSize: '0.65rem' }}>
                    {formatDuration(props.data.nodeProgress.totalDurationMs)}
                  </Typography>
                )}
              </Box>

              {status == NodeStatus.BUSY && (
                <Box className="progress">
                  <CircularProgress
                    size={28}
                    color="secondary"
                    sx={{
                      animationDuration: "200ms",
                    }}
                    {...(props.data.nodeProgress?.progressPercentage && {
                      variant: "determinate",
                      value: props.data.nodeProgress?.progressPercentage,
                    })}
                  />
                </Box>
              )}
              {(status == NodeStatus.PRE_PROCESSING || status == NodeStatus.POST_PROCESSING) && (
                <Box className="progress">
                  <l-mirage color={theme.palette.primary.readable ?? theme.palette.primary.main} />
                </Box>
              )}

              {!isNodeWorking(status) && (
                <Box className="status-badge">
                  <NodeStatusBadge status={status} />
                </Box>
              )}
            </Box>
            {props.data.nodeProgress?.stageStatus && (
              <Stepper
                orientation="vertical"
                sx={{
                  mt: 1.25,
                  mb: 1.25,
                  '& .MuiStepLabel-root': { padding: '0' },
                  '& .MuiStepLabel-label': { fontSize: '0.75rem' },
                  '& .MuiStepConnector-line': { minHeight: '10px' },
                  '& .MuiStep-root': { padding: '0' },
                }}
              >
                {Object.entries(props.data.nodeProgress.stageStatus).map(([stageName, status]) => (
                  <Step key={stageName} active={status === StageStatus.IN_PROGRESS} completed={status === StageStatus.COMPLETED}>
                    <StepLabel
                      StepIconComponent={() => getStepIcon(status)}
                      error={status === StageStatus.FAILED}
                    >
                      {stageName}
                    </StepLabel>
                  </Step>
                ))}
              </Stepper>
            )}
          </Box>
        </Grid>
        <Grid
          container
          direction="column"
          justifyContent="space-around"
          alignItems="flex-end"
          sx={{
            height: "100%",
            width: "10px",
          }}
        >
          {props.data.outputs &&
            Object.entries(props.data.outputs).map(([portId]) => (
              <Handle
                key={portId}
                id={portId}
                type="source"
                position={Position.Right}
              />
            ))}
        </Grid>
      </Grid>
    );
    
}
