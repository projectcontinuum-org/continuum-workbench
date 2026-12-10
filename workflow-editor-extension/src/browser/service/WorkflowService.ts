import { IWorkflow } from "@continuum/core";
import { IStartWorkflowResponse } from "@continuum/core";
import { injectable } from "@theia/core/shared/inversify";
import type { StartPartialWorkflowRequest } from "../../generated/api-server";
import { requirePathSegment } from "../../common/SafeEncoding";
import { readStartedWorkflow, readStartedWorkflowId, startNetworkFailure, StartWorkflowError, type StartedWorkflow } from "../../common/StartWorkflowResult";
import { NO_CONTENT_REQUEST_OPTIONS, reply, requireOk, toWorkflowModel, workflowsApi } from "./ApiClients";

@injectable()
export default class WorkflowService {

    /**
     * Starts a workflow. Resolves only when the server really started one. Rejects with a `StartWorkflowError` (see
     * common/StartWorkflowResult.ts) carrying a message that is safe to show the user when the server refused it
     * (a 4xx or 5xx), answered without a workflow id, or could not be reached. It used to resolve with whatever the
     * body parsed to, so a failed start looked like a started workflow.
     */
    async activateWorkflow(workflow: IWorkflow): Promise<IStartWorkflowResponse> {
        try {
            // The editor's reactflow nodes are the wire shape of the spec's WorkflowNode once the fields the model
            // requires are filled (a node never clicked has no `selected`); the server validates the rest.
            const response = await reply(workflowsApi.startWorkflow({
                continuumWorkflowModel: toWorkflowModel(workflow),
            }));
            return { workflowId: await readStartedWorkflowId(response) };
        } catch (error) {
            if (error instanceof StartWorkflowError) {
                throw error;
            }
            throw startNetworkFailure(error);
        }
    }

    /**
     * Starts a partial run: only the target node (or the whole loop it is in) runs, the nodes in front of it are
     * taken from `nodeToOutputsMap`. Resolves with the new run's id and the server's warnings; rejects with a
     * `StartWorkflowError` carrying the server's reason (for example the nodes that still lack a result).
     */
    async startPartialWorkflow(request: {
        workflow: IWorkflow;
        targetNodeId: string;
        nodeToOutputsMap: StartPartialWorkflowRequest['nodeToOutputsMap'];
    }): Promise<StartedWorkflow> {
        try {
            const response = await reply(workflowsApi.startPartialWorkflow({
                startPartialWorkflowRequest: {
                    workflow: toWorkflowModel(request.workflow),
                    targetNodeId: request.targetNodeId,
                    nodeToOutputsMap: request.nodeToOutputsMap,
                },
            }));
            return await readStartedWorkflow(response);
        } catch (error) {
            if (error instanceof StartWorkflowError) {
                throw error;
            }
            throw startNetworkFailure(error);
        }
    }

    async cancelWorkflow(workflowId: string, reason?: string): Promise<void> {
        const response = await reply(workflowsApi.cancelWorkflow({
            workflowId: requirePathSegment(workflowId),
            reason: reason || undefined,
        }, NO_CONTENT_REQUEST_OPTIONS));
        requireOk(response, 'cancel workflow');
    }

    async terminateWorkflow(workflowId: string, reason?: string): Promise<void> {
        const response = await reply(workflowsApi.terminateWorkflow({
            workflowId: requirePathSegment(workflowId),
            reason: reason || undefined,
        }, NO_CONTENT_REQUEST_OPTIONS));
        requireOk(response, 'terminate workflow');
    }
}
