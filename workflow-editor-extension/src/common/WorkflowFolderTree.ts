import { workflowUriSegments } from './WorkflowUriPath';

/** A workflow file of the Workflow Runs tree: `uri` is the run's `workflowUri`, `label` its file name. */
export interface WorkflowEntry {
    kind: 'workflow';
    uri: string;
    label: string;
}

/**
 * A folder of the tree. `label` may be a collapsed chain of single-child folders (`project/subfolder`); `id` is derived
 * from the folder's full path from the root, so two folders with the same name under different parents never share an id.
 */
export interface FolderEntry {
    kind: 'folder';
    id: string;
    label: string;
    children: TreeEntry[];
}

export type TreeEntry = WorkflowEntry | FolderEntry;

interface TrieNode {
    segment: string;
    workflowUri?: string;
    children: Map<string, TrieNode>;
}

/** Id of the folder at `path` (the segments from the root joined with `/`). */
export function folderEntryId(path: string): string {
    return `folder:${path}`;
}

/**
 * The folder tree of a list of workflow URIs: one folder level per path segment, the workflow file at the end, and
 * chains of folders with a single folder child collapsed into one entry labelled `a/b/c`. A URI that is also the
 * prefix of other URIs (a file and a folder of the same name) stays a workflow entry.
 */
export function workflowFolderTree(workflowUris: string[]): TreeEntry[] {
    const root: TrieNode = { segment: '', children: new Map() };
    for (const uri of workflowUris) {
        const segments = workflowUriSegments(uri);
        let current = root;
        segments.forEach((segment, index) => {
            let next = current.children.get(segment);
            if (!next) {
                next = { segment, children: new Map() };
                current.children.set(segment, next);
            }
            current = next;
            if (index === segments.length - 1) {
                current.workflowUri = uri;
            }
        });
    }
    return [...root.children.values()].map(child => toEntry(child, '', ''));
}

/** `labelPrefix` is the label collected over a collapsed chain; `parentPath` is the full path of the parent folder. */
function toEntry(node: TrieNode, labelPrefix: string, parentPath: string): TreeEntry {
    if (node.workflowUri) {
        return { kind: 'workflow', uri: node.workflowUri, label: node.segment };
    }
    const label = labelPrefix ? `${labelPrefix}/${node.segment}` : node.segment;
    const path = parentPath ? `${parentPath}/${node.segment}` : node.segment;

    if (node.children.size === 1) {
        const [onlyChild] = node.children.values();
        if (!onlyChild.workflowUri || onlyChild.children.size > 0) {
            return toEntry(onlyChild, label, path);
        }
    }

    return {
        kind: 'folder',
        id: folderEntryId(path),
        label,
        children: [...node.children.values()].map(child => toEntry(child, '', path)),
    };
}
