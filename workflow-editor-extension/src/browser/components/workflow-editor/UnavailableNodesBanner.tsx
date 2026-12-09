import React from 'react';
import { Alert, Box, Button, CircularProgress, Collapse, IconButton, Tooltip } from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import {
    availabilityRunNote,
    availabilitySummary,
    nextBannerExpanded,
    type UnavailableNodeEntry,
} from '../../../common/NodeAvailabilityWarning';

export interface UnavailableNodesBannerProps {
    entries: ReadonlyArray<UnavailableNodeEntry>;
    /** Re-runs the availability check on demand. */
    onRefresh?: () => void;
    /** True while a check is running; the refresh button is disabled and shows a spinner. */
    checking?: boolean;
    /** The last check failed; the previous result stays and a short hint is shown. */
    checkFailed?: boolean;
}

/**
 * Warning at the top of the editor: some nodes of the workflow are expired or not registered. Informational only.
 * Shows a short message with the number of affected nodes; the node list stays hidden until "Know more" is pressed
 * and collapses again once the warning clears.
 */
export default function UnavailableNodesBanner({ entries, onRefresh, checking = false, checkFailed = false }: UnavailableNodesBannerProps) {
    const [expanded, setExpanded] = React.useState(false);
    React.useEffect(() => {
        setExpanded((current) => nextBannerExpanded(current, entries));
    }, [entries]);
    if (entries.length === 0) {
        return null;
    }
    return (
        <Alert
            severity="warning"
            role="alert"
            data-testid="unavailable-nodes-banner"
            action={(
                <Box sx={{ display: 'flex', alignItems: 'center' }}>
                <Tooltip title="Re-check node availability">
                    <span>
                        <IconButton
                            color="inherit"
                            size="small"
                            aria-label="Re-check node availability"
                            data-testid="unavailable-nodes-refresh"
                            disabled={checking || !onRefresh}
                            onClick={onRefresh}>
                            {checking ? <CircularProgress color="inherit" size={16} /> : <RefreshIcon fontSize="small" />}
                        </IconButton>
                    </span>
                </Tooltip>
                <Button
                    color="inherit"
                    size="small"
                    aria-expanded={expanded}
                    aria-controls="unavailable-nodes-details"
                    data-testid="unavailable-nodes-toggle"
                    endIcon={expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                    onClick={() => setExpanded((current) => !current)}>
                    Know more
                </Button>
                </Box>
            )}
            sx={{ flex: '0 0 auto', py: 0, borderRadius: 0, maxHeight: '35vh', overflowY: 'auto' }}>
            <Box data-testid="unavailable-nodes-summary" sx={{ py: 0.5 }}>{availabilitySummary(entries)}</Box>
            {availabilityRunNote(entries) && (
                <Box data-testid="unavailable-nodes-run-note" sx={{ fontSize: '0.8rem', pb: 0.5 }}>{availabilityRunNote(entries)}</Box>
            )}
            {checkFailed && (
                <Box data-testid="unavailable-nodes-refresh-error" sx={{ fontSize: '0.8rem', pb: 0.5 }}>
                    Could not re-check node availability; showing the previous result.
                </Box>
            )}
            <Collapse in={expanded} unmountOnExit id="unavailable-nodes-details">
                <ul style={{ margin: 0, paddingLeft: 16 }} data-testid="unavailable-nodes-list">
                    {entries.map((entry) => (
                        <li key={entry.nodeModel} data-testid="unavailable-nodes-item">
                            <strong>{entry.label}</strong>{entry.count > 1 ? ` (×${entry.count})` : ''}
                            {entry.label !== entry.nodeModel ? ` — ${entry.nodeModel}` : ''}: {entry.reason}
                        </li>
                    ))}
                </ul>
            </Collapse>
        </Alert>
    );
}
