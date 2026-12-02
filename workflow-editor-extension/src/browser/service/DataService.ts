import { nodeOutputAddress } from "../../common/NodeOutputAddress";
import { networkFailure, NodeDataResult, toNodeDataResult } from "../../common/NodeDataResult";
import { requirePathSegment } from "../../common/SafeEncoding";
import type { NodeOutputPage } from "../../generated/api-server";
import { nodeOutputsApi, reply } from "./ApiClients";

export type DataPage = NodeOutputPage;

export default class DataService {

    /**
     * Reads one page of a node output of the run `workflowId`. `storedReference` is the port's `data` in the run's
     * outputs; only its node and port are used, so the run is always the one being viewed (see
     * common/NodeOutputAddress.ts). It never throws for an unusable reference, an HTTP failure or a network failure: it
     * returns why instead (`not-found` for a 404, `error` for anything else), so the caller cannot be left with an
     * unhandled rejection and a blank table. See common/NodeDataResult.ts for what each outcome means.
     */
    async getNodeData(
      workflowId: string,
      storedReference: unknown,
      page: number,
      limit: number
    ): Promise<NodeDataResult<DataPage>> {
        const address = nodeOutputAddress(workflowId, storedReference);
        if (address === undefined) {
            return { kind: "error", message: "This output has no readable location" };
        }
        try {
            const response = await reply(nodeOutputsApi.getNodeOutputPage({
                workflowId: requirePathSegment(address.workflowId),
                nodeId: requirePathSegment(address.nodeId),
                outputId: requirePathSegment(address.outputId),
                page,
                pageSize: limit,
            }));
            return await toNodeDataResult<DataPage>(response);
        } catch (e) {
            return networkFailure(e);
        }
    }
}
