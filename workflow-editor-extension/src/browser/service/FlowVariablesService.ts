import type { ContinuumWorkflowModel, FlowVariablesResponse } from '../../generated/api-server';
import { FlowVariablesQuery, flowVariablesQueryKey } from '../../common/FlowVariablePresentation';
import { reply, workflowsApi } from './ApiClients';

const MAX_CACHED_ANSWERS = 20;

/**
 * Asks the server what flow variables a node can read (`POST /api/v1/workflow/flow-variables`). The server applies
 * the orchestrator's merge rule; the editor only sends the graph and the stored own variables. Answers are kept per
 * request key (graph shape, target, stored variables), so reopening a dialog or editing something that does not
 * change the answer (a node's position or a property) does not ask again.
 */
export default class FlowVariablesService {
    private readonly answers = new Map<string, Promise<FlowVariablesResponse>>();

    /** Rejects with a message that is safe to show when the server refused the request or could not be reached. */
    get(query: FlowVariablesQuery): Promise<FlowVariablesResponse> {
        const key = flowVariablesQueryKey(query);
        const known = this.answers.get(key);
        if (known) {
            return known;
        }
        const pending = this.fetch(query);
        this.answers.set(key, pending);
        pending.catch(() => this.answers.delete(key));
        while (this.answers.size > MAX_CACHED_ANSWERS) {
            this.answers.delete(this.answers.keys().next().value as string);
        }
        return pending;
    }

    private async fetch(query: FlowVariablesQuery): Promise<FlowVariablesResponse> {
        let response;
        try {
            response = await reply(workflowsApi.getFlowVariables({
                flowVariablesRequest: {
                    workflow: query.workflow as unknown as ContinuumWorkflowModel,
                    targetNodeId: query.targetNodeId,
                    nodeToOutputsMap: query.nodeToOutputsMap as never,
                },
            }));
        } catch (error) {
            throw new Error(error instanceof Error ? error.message : 'the server could not be reached');
        }
        if (!response.ok) {
            throw new Error(`${response.status} ${response.statusText}`.trim());
        }
        return response.data;
    }
}

/** One shared instance: the answer cache is per editor session. */
export const flowVariablesService = new FlowVariablesService();
