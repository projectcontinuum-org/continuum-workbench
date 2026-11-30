import React from 'react';
import { Alert, AlertTitle, Box } from '@mui/material';

interface WorkflowEditorLoadErrorProps {
    error: Error;
}

/** Shown in place of the canvas when the workflow could not be rendered, so the editor never turns into a blank page. */
export default function WorkflowEditorLoadError({ error }: WorkflowEditorLoadErrorProps) {
    return (
        <Box data-testid="workflow-editor-load-error" sx={{ p: 2 }}>
            <Alert severity="error">
                <AlertTitle>This workflow could not be displayed</AlertTitle>
                <Box data-testid="workflow-editor-load-error-message" sx={{ wordBreak: 'break-word' }}>
                    {error.message || String(error)}
                </Box>
                <Box sx={{ mt: 1 }}>
                    The workflow file is probably invalid, for example a node that refers to a loop that does not exist.
                    Fix the file; the editor reloads it when it changes on disk.
                </Box>
            </Alert>
        </Box>
    );
}
