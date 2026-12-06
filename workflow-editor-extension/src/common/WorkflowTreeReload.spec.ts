import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TreeEntry, workflowFolderTree } from './WorkflowFolderTree';
import { appendUniqueUris, carryTreeState, RebuildableNode } from './WorkflowTreeReload';

/** The tree nodes the widget builds from the folder layout: collapsed, unselected, folders with their children. */
const toNodes = (entries: TreeEntry[]): RebuildableNode[] => entries.map(entry => entry.kind === 'workflow'
    ? { id: `workflow:${entry.uri}`, expanded: false, selected: false, children: [] }
    : { id: entry.id, expanded: false, selected: false, children: toNodes(entry.children) });

const allIds = (nodes: readonly RebuildableNode[]): string[] =>
    nodes.flatMap(node => [node.id, ...allIds(node.children ?? [])]);

const find = (nodes: readonly RebuildableNode[], id: string): RebuildableNode | undefined => {
    for (const node of nodes) {
        const hit = node.id === id ? node : find(node.children ?? [], id);
        if (hit) { return hit; }
    }
    return undefined;
};

test('appending a page keeps the loaded URIs in order and drops the ones already loaded', () => {
    assert.deepEqual(appendUniqueUris(['a/1.cwf', 'b/2.cwf'], ['b/2.cwf', 'c/3.cwf']), ['a/1.cwf', 'b/2.cwf', 'c/3.cwf']);
});

test('appending a page does not change the loaded list it is given', () => {
    const loaded = ['a/1.cwf'];
    appendUniqueUris(loaded, ['b/2.cwf']);

    assert.deepEqual(loaded, ['a/1.cwf']);
});

test('a folder split across two pages is one folder when the tree is rebuilt from both pages', () => {
    const page1 = ['a/x/1.cwf', 'a/y/2.cwf'];
    const page2 = ['a/y/3.cwf'];

    const nodes = toNodes(workflowFolderTree(appendUniqueUris(page1, page2)));

    assert.deepEqual(nodes.map(node => node.id), ['folder:a']);
    assert.deepEqual(nodes[0].children?.map(node => node.id), ['folder:a/x', 'folder:a/y']);
    assert.deepEqual(find(nodes, 'folder:a/y')?.children?.map(node => node.id), ['workflow:a/y/2.cwf', 'workflow:a/y/3.cwf']);
    const ids = allIds(nodes);
    assert.equal(new Set(ids).size, ids.length, `duplicate ids in ${JSON.stringify(ids)}`);
});

test('a rebuilt tree keeps the expanded state of folders and workflows by id', () => {
    const previous = toNodes(workflowFolderTree(['a/x/1.cwf', 'a/y/2.cwf']));
    find(previous, 'folder:a')!.expanded = true;
    find(previous, 'folder:a/y')!.expanded = true;
    find(previous, 'workflow:a/y/2.cwf')!.expanded = true;

    const rebuilt = toNodes(workflowFolderTree(['a/x/1.cwf', 'a/y/2.cwf', 'a/y/3.cwf']));
    carryTreeState(previous, rebuilt);

    assert.equal(find(rebuilt, 'folder:a')!.expanded, true);
    assert.equal(find(rebuilt, 'folder:a/y')!.expanded, true);
    assert.equal(find(rebuilt, 'workflow:a/y/2.cwf')!.expanded, true);
    assert.equal(find(rebuilt, 'folder:a/x')!.expanded, false);
    assert.equal(find(rebuilt, 'workflow:a/y/3.cwf')!.expanded, false);
});

test('a rebuilt tree keeps the selection by id', () => {
    const previous = toNodes(workflowFolderTree(['a/x/1.cwf', 'a/y/2.cwf']));
    find(previous, 'folder:a/x')!.selected = true;

    const rebuilt = toNodes(workflowFolderTree(['a/x/1.cwf', 'a/y/2.cwf', 'b/3.cwf']));
    carryTreeState(previous, rebuilt);

    assert.deepEqual(allIds(rebuilt).filter(id => find(rebuilt, id)!.selected), ['folder:a/x']);
});

test('a folder that a later page splits keeps its state and the new parent folder starts collapsed', () => {
    const previous = toNodes(workflowFolderTree(['a/x/y/1.cwf']));
    assert.equal(previous[0].id, 'folder:a/x/y');
    previous[0].expanded = true;

    const rebuilt = toNodes(workflowFolderTree(['a/x/y/1.cwf', 'a/z/2.cwf']));
    carryTreeState(previous, rebuilt);

    assert.equal(find(rebuilt, 'folder:a')!.expanded, false);
    assert.equal(find(rebuilt, 'folder:a/x/y')!.expanded, true);
});

test('nodes without an expanded flag (load more) never become expanded', () => {
    const previous: RebuildableNode[] = [{ id: 'x', expanded: true }];
    const rebuilt: RebuildableNode[] = [{ id: 'x' }];
    carryTreeState(previous, rebuilt);

    assert.equal(rebuilt[0].expanded, undefined);
});
