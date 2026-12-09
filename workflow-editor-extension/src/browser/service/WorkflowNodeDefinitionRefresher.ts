import { refreshNodeDefinitions, RefreshMode, RefreshOptions, RefreshResult } from '../../common/NodeDefinitionRefresh';
import type { NodeLike } from '../../common/NodeDefinitionMerge';
import NodeExplorerService from './NodeExplorerService';

/**
 * Looks the registered definition of each node model up by exact id and refreshes a workflow's nodes with it (the rules
 * are in `common/NodeDefinitionRefresh.ts`). Thin glue: no merge logic lives here.
 */
export default class WorkflowNodeDefinitionRefresher {
    constructor(private readonly nodeExplorer: NodeExplorerService = new NodeExplorerService()) {}

    refresh<N extends NodeLike>(nodes: ReadonlyArray<N>, mode: RefreshMode, options?: RefreshOptions): Promise<RefreshResult<N>> {
        return refreshNodeDefinitions(nodes, (nodeModel) => this.nodeExplorer.getNodeDefinition(nodeModel), mode, options);
    }
}
