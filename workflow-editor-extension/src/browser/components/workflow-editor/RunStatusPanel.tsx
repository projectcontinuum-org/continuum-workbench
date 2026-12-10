import React from 'react';
import { Box, Button } from '@mui/material';
import StopCircleIcon from '@mui/icons-material/StopCircle';
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew';
import RunStatusIcon from '../workflow-viewer/RunStatusIcon';

interface RunStatusPanelProps {
    status: string;
    /** Stop can be requested now (the run exists and no stop is under way). */
    canStop: boolean;
    /** No final status could be confirmed: offer to release the editor without one. */
    unconfirmed: boolean;
    onStop: () => void;
    onTerminate: () => void;
    onUnlock: () => void;
}

/** Shown while a Play run owns the editor: the run's status, Stop, and Terminate once the stop is under way. */
export default function RunStatusPanel({ status, canStop, unconfirmed, onStop, onTerminate, onUnlock }: RunStatusPanelProps) {
    return (
        <Box data-testid="run-status-panel" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <span data-testid="run-status-icon" data-status={status}><RunStatusIcon status={status} /></span>
            <Button
                data-testid="run-stop-button"
                variant="outlined"
                color="warning"
                size="small"
                disabled={!canStop}
                startIcon={<StopCircleIcon />}
                onClick={onStop}>
                Stop
            </Button>
            {unconfirmed && (
                <Button
                    data-testid="run-unlock-button"
                    variant="outlined"
                    size="small"
                    title="The final status is unknown. Unlocking only frees the editor; the run is not stopped."
                    onClick={onUnlock}>
                    Status unknown - unlock
                </Button>
            )}
            {status === 'CANCELLING' && (
                <Button
                    data-testid="run-terminate-button"
                    variant="outlined"
                    color="error"
                    size="small"
                    startIcon={<PowerSettingsNewIcon />}
                    onClick={onTerminate}>
                    Terminate
                </Button>
            )}
        </Box>
    );
}
