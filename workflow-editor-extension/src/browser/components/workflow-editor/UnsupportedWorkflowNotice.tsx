import React from 'react';
import { Alert } from '@mui/material';

export interface UnsupportedWorkflowNoticeProps {
    /** Why the file was not opened (already safe to show as text). */
    reason: string;
}

/** Shown in place of the canvas when the opened `.cwf` is in a format version this workbench does not support. */
export default function UnsupportedWorkflowNotice({ reason }: UnsupportedWorkflowNoticeProps) {
    return (
        <Alert severity="error" sx={{ m: 2 }} data-testid="workflow-editor-unsupported-version">
            {reason}
        </Alert>
    );
}
