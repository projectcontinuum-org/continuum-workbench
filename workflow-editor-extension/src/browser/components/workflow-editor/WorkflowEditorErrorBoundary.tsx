import React from 'react';
import WorkflowEditorLoadError from './WorkflowEditorLoadError';

interface WorkflowEditorErrorBoundaryState {
    error?: Error;
}

/**
 * Catches errors thrown while rendering the canvas. Without it React unmounts the whole editor and the user sees a
 * blank page. Mount it with a `key` that changes when the workflow is reloaded so a fixed file clears the error.
 */
export default class WorkflowEditorErrorBoundary extends React.Component<React.PropsWithChildren, WorkflowEditorErrorBoundaryState> {
    state: WorkflowEditorErrorBoundaryState = {};

    static getDerivedStateFromError(error: Error): WorkflowEditorErrorBoundaryState {
        return { error };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo): void {
        console.error('Workflow editor failed to render the workflow', error, info.componentStack);
    }

    render(): React.ReactNode {
        return this.state.error
            ? <WorkflowEditorLoadError error={this.state.error} />
            : this.props.children;
    }
}
