import { injectable } from "@theia/core/shared/inversify";
import { INodeExplorerTreeItem } from "@continuum/core";
import { nodeExplorerApi, reply, requireOk } from "./ApiClients";
import { DefinitionLookupError, lookupRegistered } from "../../common/NodeDefinitionRefresh";
import { requirePathSegment } from "../../common/SafeEncoding";

@injectable()
export default class NodeExplorerService {

    async getChildren(parentId: string = ""): Promise<INodeExplorerTreeItem[]> {
        const response = await reply(nodeExplorerApi.listNodeExplorerChildren({ parentId: parentId || undefined }));
        requireOk(response, 'load node explorer children');
        // NodeExplorerItem is the wire shape of INodeExplorerTreeItem (the core type carries the editor's own node types).
        return response.data as unknown as INodeExplorerTreeItem[];
    }

    async getDocumentation(nodeId: string): Promise<string> {
        // Markdown, not JSON: keep axios from parsing a document that happens to look like JSON.
        const response = await reply(nodeExplorerApi.getNodeDocumentation(
            { nodeId: requirePathSegment(nodeId) },
            { responseType: 'text', transformResponse: (body) => body },
        ));
        if (!response.ok) {
            throw new Error(`Documentation not found: ${response.status} ${response.statusText}`);
        }
        return response.data;
    }

    /**
     * The complete registered definition of one node by exact id; `undefined` when none is registered (404), and for an
     * id that cannot be a single URL path segment (`..`), which no node type can have and which is never sent. Rejects
     * on any other failure.
     */
    async getNodeDefinition(nodeId: string): Promise<Record<string, any> | undefined> {
        return lookupRegistered(nodeId, async (segment) => {
            const response = await reply(nodeExplorerApi.getNodeDefinition({ nodeId: requirePathSegment(segment) }));
            if (response.status === 404) {
                return undefined;
            }
            if (!response.ok) {
                throw new DefinitionLookupError(response.status, `Failed to load the node definition: ${response.status} ${response.statusText}`);
            }
            return response.data as unknown as Record<string, any>;
        });
    }

    /** Whether each node type id is live, expired or unregistered, in one request. Rejects on any non-2xx. */
    async getNodeAvailability(nodeIds: string[]): Promise<Array<{ nodeId: string; status: string }>> {
        const response = await reply(nodeExplorerApi.getNodeAvailability({ nodeAvailabilityRequest: { nodeIds } }));
        requireOk(response, 'check node availability');
        return (response.data as unknown as { nodes: Array<{ nodeId: string; status: string }> }).nodes;
    }

    async search(query: string): Promise<INodeExplorerTreeItem[]> {
        if (!query.trim()) return [];
        const response = await reply(nodeExplorerApi.searchNodes({ query }));
        requireOk(response, 'search nodes');
        return response.data as unknown as INodeExplorerTreeItem[];
    }
}
