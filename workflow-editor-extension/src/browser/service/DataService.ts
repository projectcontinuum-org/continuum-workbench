import { networkFailure, NodeDataResult, toNodeDataResult } from "../../common/NodeDataResult";
import { requirePathSegment } from "../../common/SafeEncoding";
import type { NodeOutputPage } from "../../generated/api-server";
import { nodeOutputsApi, reply } from "./ApiClients";

export type DataPage = NodeOutputPage;

export default class DataService {

    /**
     * Reads one page of a node output of the run `workflowId`. The node id and output id come from the caller
     * (the run viewer's selected node and the selected output port), not from parsing the backend's stored output
     * reference. It never throws for an HTTP failure or a network failure: it returns why instead (`not-found` for
     * a 404, `error` for anything else), so the caller cannot be left with an unhandled rejection and a blank table.
     * See common/NodeDataResult.ts for what each outcome means.
     */
    async getNodeData(
      workflowId: string,
      nodeId: string,
      outputId: string,
      page: number,
      limit: number
    ): Promise<NodeDataResult<DataPage>> {
        try {
            const response = await reply(nodeOutputsApi.getNodeOutputPage({
                workflowId: requirePathSegment(workflowId),
                nodeId: requirePathSegment(nodeId),
                outputId: requirePathSegment(outputId),
                page,
                pageSize: limit,
            }));
            return await toNodeDataResult<DataPage>(response);
        } catch (e) {
            return networkFailure(e);
        }
    }
}
