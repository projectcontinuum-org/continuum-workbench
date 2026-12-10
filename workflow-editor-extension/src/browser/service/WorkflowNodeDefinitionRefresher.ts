import { DEFINITION_LOOKUP_CONCURRENCY, DefinitionLookupScheduler, LookupPriority, refreshThroughScheduler, TaskQueue } from '../../common/DefinitionLookupQueue';
import type { RefreshMode, RefreshResult } from '../../common/NodeDefinitionRefresh';
import type { NodeLike } from '../../common/NodeDefinitionMerge';
import NodeExplorerService from './NodeExplorerService';
import PQueueTaskQueue from './PQueueTaskQueue';

/**
 * Looks the registered definition of each node model up by exact id and refreshes a workflow's nodes with it (the rules
 * are in `common/NodeDefinitionRefresh.ts`). Thin glue: no merge or scheduling logic lives here.
 *
 * One instance belongs to one editor widget and is shared by everything that looks node definitions up for it: the
 * background refresh after open and reload, Run and Play. They all go through the same queue, so the editor never has
 * more than `DEFINITION_LOOKUP_CONCURRENCY` lookups in flight and a node type that is already being looked up is not
 * asked for twice. `dispose` (when the widget closes) clears the queue and ignores late answers.
 */
export default class WorkflowNodeDefinitionRefresher {
    private readonly scheduler: DefinitionLookupScheduler;

    constructor(
        nodeExplorer: NodeExplorerService = new NodeExplorerService(),
        queue: TaskQueue = new PQueueTaskQueue(DEFINITION_LOOKUP_CONCURRENCY),
    ) {
        this.scheduler = new DefinitionLookupScheduler(queue, (nodeModel) => nodeExplorer.getNodeDefinition(nodeModel));
    }

    /**
     * `priority`: `background` for the refresh after open/reload, `run` for a Run or Play the user waits for (served
     * first). Rejects with a `DefinitionLookupCancelledError` when the refresher is disposed meanwhile.
     */
    refresh<N extends NodeLike>(nodes: ReadonlyArray<N>, mode: RefreshMode, priority: LookupPriority = 'background'): Promise<RefreshResult<N>> {
        return refreshThroughScheduler(this.scheduler, nodes, mode, priority);
    }

    dispose(): void {
        this.scheduler.dispose();
    }
}
