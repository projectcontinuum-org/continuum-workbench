import React from 'react';
import { IWorkflow } from '@continuum/core';
import NodeOutputViewer from '../node-output-viewer/NodeOutputViewer';
import { PreviewSource } from '../../../common/NodePlayPresentation';

interface EditorOutputDialogProps {
    nodeId: string | null;
    source: PreviewSource | undefined;
    onClose: () => void;
}

/** Hosts the output viewer for the editor's last run; reads the live outputs so it follows a running update. */
export default function EditorOutputDialog({ nodeId, source, onClose }: EditorOutputDialogProps) {
    const nodeOutputs = nodeId && source ? source.nodeToOutputsMap[nodeId] : undefined;
    const workflowId = nodeId ? source?.workflowIdByNode?.[nodeId] ?? source?.workflowId : undefined;
    // Without a run to read from there is nothing to preview.
    if (!nodeId || !source || !nodeOutputs || !workflowId) return null;
    return (
        <NodeOutputViewer
            open={true}
            onClose={onClose}
            nodeOutputs={nodeOutputs as never}
            workflowId={workflowId}
            nodeId={nodeId}
            workflowSnapshot={source.snapshot as unknown as IWorkflow}
            nodeToOutputsMap={source.nodeToOutputsMap as never}/>
    );
}
