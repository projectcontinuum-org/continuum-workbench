import { TreeImpl, CompositeTreeNode, TreeNode } from '@theia/core/lib/browser/tree';
import { ExpandableTreeNode } from '@theia/core/lib/browser/tree/tree-expansion';
import { SelectableTreeNode } from '@theia/core/lib/browser/tree/tree-selection';
import { injectable, inject } from '@theia/core/shared/inversify';
import { IWorkflowRunItem } from '@continuum/core';
import WorkflowRunsService from '../../service/WorkflowRunsService';
import WorkflowScheduleService from '../../service/WorkflowScheduleService';
import { RunGroup, runGroupKey, runGroupLabel } from '../../../common/RunGroups';
import { loadRunGroups, RunGroupsResult } from '../../../common/RunGroupLoading';
import { appendPage } from '../../../common/PageAppend';
import { TreeEntry, workflowFolderTree } from '../../../common/WorkflowFolderTree';
import { appendUniqueUris, carryTreeState } from '../../../common/WorkflowTreeReload';

/**
 * Folder node representing a directory in the workflow URI path.
 * Children are pre-populated (no API call needed to expand).
 */
export interface FolderNode extends ExpandableTreeNode, SelectableTreeNode {
    nodeType: 'folder';
}

export namespace FolderNode {
    export function is(node: TreeNode | undefined): node is FolderNode {
        return !!node && 'nodeType' in node && (node as FolderNode).nodeType === 'folder';
    }
}

/**
 * Workflow node representing a distinct workflow (by the `workflowUri` its runs carry). Expandable — children are
 * `ScheduleNode`s (one per run group) loaded lazily from the API.
 */
export interface WorkflowNode extends ExpandableTreeNode, SelectableTreeNode {
    nodeType: 'workflow';
    /** The workflow's path, as stored on its runs. */
    workflowUri: string;
}

export namespace WorkflowNode {
    export function is(node: TreeNode | undefined): node is WorkflowNode {
        return !!node && 'nodeType' in node && (node as WorkflowNode).nodeType === 'workflow';
    }
}

/**
 * Group node sitting between a `WorkflowNode` and its `WorkflowRunNode`s: the runs of one schedule (named for the
 * schedule, e.g. `GreenOtter37`) or the runs without a schedule. Children are run instances pre-populated from a
 * page-0 fetch of the group; a trailing `LoadMoreNode` paginates further.
 */
export interface ScheduleNode extends ExpandableTreeNode, SelectableTreeNode {
    nodeType: 'schedule';
    /** Which runs this node holds; the group selects them in the API query. */
    group: RunGroup;
}

export namespace ScheduleNode {
    export function is(node: TreeNode | undefined): node is ScheduleNode {
        return !!node && 'nodeType' in node && (node as ScheduleNode).nodeType === 'schedule';
    }
}

/**
 * Child node representing a single workflow run instance
 */
export interface WorkflowRunNode extends SelectableTreeNode {
    nodeType: 'run';
    runData: IWorkflowRunItem;
}

export namespace WorkflowRunNode {
    export function is(node: TreeNode | undefined): node is WorkflowRunNode {
        return !!node && 'nodeType' in node && (node as WorkflowRunNode).nodeType === 'run';
    }
}

/**
 * "Load more..." placeholder node for pagination
 */
export interface LoadMoreNode extends SelectableTreeNode {
    nodeType: 'load-more';
    parentNodeId: string;
    nextPage: number;
    pageSize: number;
    loadType: 'workflows' | 'runs';
}

export namespace LoadMoreNode {
    export function is(node: TreeNode | undefined): node is LoadMoreNode {
        return !!node && 'nodeType' in node && (node as LoadMoreNode).nodeType === 'load-more';
    }
}

/**
 * Invisible root node
 */
export interface WorkflowRunsRootNode extends CompositeTreeNode {
    nodeType: 'root';
}

export namespace WorkflowRunsRootNode {
    export function is(node: TreeNode | undefined): node is WorkflowRunsRootNode {
        return !!node && 'nodeType' in node && (node as WorkflowRunsRootNode).nodeType === 'root';
    }

    export function create(): WorkflowRunsRootNode {
        return {
            id: 'workflow-runs-root',
            name: 'Workflow Runs',
            nodeType: 'root',
            visible: false,
            children: [],
            parent: undefined
        };
    }
}

/**
 * Tree data provider for Workflow Runs.
 * Builds a folder hierarchy from flat workflow URIs and
 * lazily loads run instances per workflow, grouped by schedule.
 */
@injectable()
export class WorkflowRunsTree extends TreeImpl {

    @inject(WorkflowRunsService)
    protected readonly workflowRunsService!: WorkflowRunsService;

    @inject(WorkflowScheduleService)
    protected readonly workflowScheduleService!: WorkflowScheduleService;

    /** RSQL time filter fragment, set by the widget toolbar */
    public timeFilter: string | undefined;

    /** Page size for API calls, controlled by toolbar dropdown */
    public pageSize: number = 50;

    /** Every workflow URI loaded into the root so far, in page order; the folder layout is rebuilt from it. */
    protected loadedWorkflowUris: string[] = [];

    /** Counts the reloads of the root, so a "Load more" that was still loading during a reload is dropped. */
    protected workflowLoadGeneration = 0;

    protected override async resolveChildren(parent: CompositeTreeNode): Promise<TreeNode[]> {
        if (WorkflowRunsRootNode.is(parent)) {
            (parent as any).loading = true;
            this.fireChanged();
            try {
                return await this.loadWorkflowTree(parent, 0) ?? [];
            } finally {
                (parent as any).loading = false;
            }
        }
        // Folder and schedule nodes already have children populated — just return them
        if (FolderNode.is(parent) || ScheduleNode.is(parent)) {
            return [...parent.children];
        }
        if (WorkflowNode.is(parent)) {
            (parent as any).loading = true;
            this.fireChanged();
            try {
                return await this.loadSchedules(parent);
            } finally {
                (parent as any).loading = false;
            }
        }
        return [];
    }

    /**
     * Load a page of distinct workflow URIs and build the folder tree of ALL workflows loaded so far. A workflow's
     * manual and scheduled runs carry the same `workflowUri`, so each distinct URI is one workflow node. Page 0 starts
     * the list over (every reload of the root, whether from a refresh or a changed time filter or page size, goes
     * through page 0); later pages are added to it. Returns `undefined` when the page could not be loaded or the root
     * was reloaded while it loaded (the page then belongs to an outdated list).
     */
    async loadWorkflowTree(root: CompositeTreeNode, page: number): Promise<TreeNode[] | undefined> {
        if (page === 0) {
            this.workflowLoadGeneration++;
            this.loadedWorkflowUris = [];
        }
        const generation = this.workflowLoadGeneration;
        try {
            const result = await this.workflowRunsService.getDistinctWorkflows(
                this.timeFilter, page, this.pageSize
            );
            if (generation !== this.workflowLoadGeneration) return undefined;
            this.loadedWorkflowUris = appendUniqueUris(this.loadedWorkflowUris, result.content);

            const nodes: TreeNode[] = workflowFolderTree(this.loadedWorkflowUris).map(entry => this.entryToTreeNode(entry, root));

            if (page + 1 < result.totalPages) {
                nodes.push(this.toLoadMoreNode(root, page + 1, 'workflows'));
            }
            return nodes;
        } catch (error) {
            console.error('[WorkflowRunsTree] Failed to load workflows:', error);
            return undefined;
        }
    }

    /**
     * Load the group tier of a workflow node: one `ScheduleNode` per run group that has runs (see
     * `loadRunGroups` for the rules), each with its first page of runs and a trailing "Load more" when more exist.
     */
    async loadSchedules(parent: WorkflowNode): Promise<TreeNode[]> {
        let result: RunGroupsResult<IWorkflowRunItem>;
        try {
            result = await loadRunGroups<IWorkflowRunItem>({
                listSchedules: () => this.workflowScheduleService.listSchedules(),
                listRuns: (group, page) => this.workflowRunsService.getRunsByGroup(
                    parent.workflowUri, group, this.timeFilter, page, this.pageSize
                ),
            }, parent.workflowUri);
        } catch (error) {
            console.error('[WorkflowRunsTree] Failed to load run groups for:', parent.workflowUri, error);
            return [];
        }
        if (result.scheduleListError !== undefined) {
            console.error('[WorkflowRunsTree] Failed to list schedules for:', parent.workflowUri, result.scheduleListError);
        }
        for (const { group, error } of result.groupErrors) {
            console.error('[WorkflowRunsTree] Failed to load runs of', runGroupLabel(group), 'for:', parent.workflowUri, error);
        }

        return result.groups.map(({ group, runs, hasMore }) => {
            const scheduleNode = this.toScheduleNode(group, parent);
            const children: TreeNode[] = runs.map(run => this.toRunNode(run, scheduleNode));
            if (hasMore) {
                children.push(this.toLoadMoreNode(scheduleNode, 1, 'runs'));
            }
            (scheduleNode as any).children = children;
            return scheduleNode;
        });
    }

    /**
     * Fetch one page of runs of a group. Returns run nodes plus a trailing `LoadMoreNode` when more pages remain.
     * Used by "Load more" inside a `ScheduleNode`. Nodes are parented to the owning `ScheduleNode` so ids stay
     * unique per group. The workflow is the group node's parent `WorkflowNode`.
     */
    async loadScheduleRuns(parent: ScheduleNode, page: number): Promise<TreeNode[]> {
        const workflow = parent.parent;
        if (!WorkflowNode.is(workflow)) {
            console.error('[WorkflowRunsTree] Run group without a workflow node:', parent.id);
            return [];
        }
        try {
            const result = await this.workflowRunsService.getRunsByGroup(
                workflow.workflowUri, parent.group, this.timeFilter, page, this.pageSize
            );
            const nodes: TreeNode[] = result.content.map(run => this.toRunNode(run, parent));
            if (page + 1 < result.totalPages) {
                nodes.push(this.toLoadMoreNode(parent, page + 1, 'runs'));
            }
            return nodes;
        } catch (error) {
            console.error('[WorkflowRunsTree] Failed to load runs for:', workflow.workflowUri, runGroupLabel(parent.group), error);
            return [];
        }
    }

    /**
     * Handle "Load more" click — append next page to parent's children.
     * For 'workflows', the folder tree is rebuilt from all loaded pages; expanded and selected nodes keep their state.
     * For 'runs', the next page of a single group is appended to its ScheduleNode.
     *
     * The new children go through `setChildren`, not a direct assignment to `parent.children`: the tree widget walks
     * rows through each node's `nextSibling` link, and `setChildren` is what links the new nodes (and drops the old
     * "Load more" row from the previous last node) and registers them with the tree before it announces the change.
     * Assigning `children` and firing a change left the view on the old rows, so the click did nothing visible and
     * the next click asked for the same page again.
     */
    async loadMore(loadMoreNode: LoadMoreNode): Promise<void> {
        const parent = loadMoreNode.parent;
        if (!parent || !CompositeTreeNode.is(parent)) return;

        if (loadMoreNode.loadType === 'workflows' && WorkflowRunsRootNode.is(parent)) {
            // The whole folder layout is rebuilt from every page loaded so far (a folder can be split across pages),
            // so the result already holds the new "Load more" node when more pages remain. A failed or outdated
            // load leaves the tree, including its "Load more" row, as it is.
            const rebuilt = await this.loadWorkflowTree(parent, loadMoreNode.nextPage);
            if (!rebuilt) return;
            carryTreeState(parent.children, rebuilt);
            await this.setChildren(parent, rebuilt);
        } else if (loadMoreNode.loadType === 'runs' && ScheduleNode.is(parent)) {
            const newNodes = await this.loadScheduleRuns(parent, loadMoreNode.nextPage);
            await this.setChildren(parent, appendPage(parent.children, loadMoreNode.id, newNodes));
        }
    }

    /** A tree node for an entry of the pure folder layout; folders carry their pre-built children. */
    protected entryToTreeNode(entry: TreeEntry, parent: CompositeTreeNode): TreeNode {
        if (entry.kind === 'workflow') {
            return this.toWorkflowNode(entry.uri, entry.label, parent);
        }
        const folderNode: FolderNode = {
            id: entry.id,
            name: entry.label,
            parent,
            visible: true,
            nodeType: 'folder',
            expanded: false,
            selected: false,
            children: []
        };
        (folderNode as any).children = entry.children.map(child => this.entryToTreeNode(child, folderNode));
        return folderNode;
    }

    protected toWorkflowNode(uri: string, displayName: string, parent: CompositeTreeNode): WorkflowNode {
        // Remove file extension from display name
        const name = displayName.replace(/\.[^.]+$/, '');
        return {
            id: `workflow:${uri}`,
            name,
            parent,
            visible: true,
            nodeType: 'workflow',
            workflowUri: uri,
            expanded: false,
            selected: false,
            children: []
        };
    }

    /** The id uses the group key (the schedule id), never the label, so equal labels stay distinct nodes. */
    protected toScheduleNode(group: RunGroup, parent: WorkflowNode): ScheduleNode {
        return {
            id: `schedule:${parent.workflowUri}:${runGroupKey(group)}`,
            name: runGroupLabel(group),
            parent,
            visible: true,
            nodeType: 'schedule',
            group,
            expanded: false,
            selected: false,
            children: []
        };
    }

    protected toRunNode(run: IWorkflowRunItem, parent: ScheduleNode | undefined): WorkflowRunNode {
        const dateLabel = this.formatDateTime(run.updatedAt || run.createdAt);
        return {
            id: `run:${run.workflowId}`,
            name: dateLabel,
            parent,
            visible: true,
            nodeType: 'run',
            selected: false,
            runData: run
        };
    }

    protected toLoadMoreNode(
        parent: CompositeTreeNode,
        nextPage: number,
        loadType: 'workflows' | 'runs'
    ): LoadMoreNode {
        return {
            id: `load-more:${parent?.id ?? 'unknown'}:${nextPage}`,
            name: 'Load more...',
            parent,
            visible: true,
            nodeType: 'load-more',
            selected: false,
            parentNodeId: parent?.id ?? '',
            nextPage,
            pageSize: this.pageSize,
            loadType
        };
    }

    protected formatDateTime(isoString: string): string {
        try {
            const date = new Date(isoString);
            return date.toLocaleString(undefined, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });
        } catch {
            return isoString;
        }
    }
}
