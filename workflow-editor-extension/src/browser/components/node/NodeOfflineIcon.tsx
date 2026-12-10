import * as React from 'react';
import Tooltip from '@mui/material/Tooltip';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import { useNodeAvailabilityLabel } from '../workflow-editor/NodeAvailabilityContext';

/** Warning icon in a node's header when its type is expired or not registered; renders nothing for a live node or outside the editor. */
export default function NodeOfflineIcon({ nodeId }: { nodeId: string }) {
    const label = useNodeAvailabilityLabel(nodeId);
    if (!label) return null;
    return (
        <Tooltip title={label} disableInteractive>
            <span
                className="node-offline-icon"
                role="img"
                aria-label={label}
                data-testid={`node-offline-icon-${nodeId}`}>
                <CloudOffIcon fontSize="small" />
            </span>
        </Tooltip>
    );
}
