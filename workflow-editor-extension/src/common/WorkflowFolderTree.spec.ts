import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FolderEntry, TreeEntry, workflowFolderTree } from './WorkflowFolderTree';

const folder = (entry: TreeEntry): FolderEntry => {
    assert.equal(entry.kind, 'folder');
    return entry as FolderEntry;
};

test('a workflow in the root is a workflow entry with its file name', () => {
    assert.deepEqual(workflowFolderTree(['wf.cwf']), [{ kind: 'workflow', uri: 'wf.cwf', label: 'wf.cwf' }]);
});

test('single-child folder chains collapse into one labelled folder', () => {
    const [entry] = workflowFolderTree(['a/b/c/wf.cwf']);

    assert.equal(folder(entry).label, 'a/b/c');
    assert.equal(folder(entry).id, 'folder:a/b/c');
    assert.deepEqual(folder(entry).children, [{ kind: 'workflow', uri: 'a/b/c/wf.cwf', label: 'wf.cwf' }]);
});

test('a folder with two children is not collapsed and its children get ids from their full path', () => {
    const [entry] = workflowFolderTree(['a/x/one.cwf', 'a/y/two.cwf']);

    assert.equal(folder(entry).label, 'a');
    assert.deepEqual(folder(entry).children.map(child => (child as FolderEntry).id), ['folder:a/x', 'folder:a/y']);
});

test('the same subfolder name under two top-level folders gets two different ids', () => {
    // Each top-level folder has two folder children, so nothing collapses and both `run1` and both `other` are nested
    // labels that an id taken from the label alone would share.
    const entries = workflowFolderTree(['systest/run1/a.cwf', 'systest/other/b.cwf', 'a:b/run1/c.cwf', 'a:b/other/d.cwf']);
    const ids: string[] = [];
    const collect = (list: TreeEntry[]): void => list.forEach(entry => {
        if (entry.kind === 'folder') { ids.push(entry.id); collect(entry.children); }
    });
    collect(entries);

    assert.equal(new Set(ids).size, ids.length, `duplicate folder ids in ${JSON.stringify(ids)}`);
    assert.deepEqual(ids.sort(), [
        'folder:a:b', 'folder:a:b/other', 'folder:a:b/run1', 'folder:systest', 'folder:systest/other', 'folder:systest/run1',
    ]);
});

test('a folder name with a colon is one segment, never a scheme', () => {
    const [entry] = workflowFolderTree(['a:b/c.cwf']);

    assert.equal(folder(entry).label, 'a:b');
});

test('a file and a folder of the same name stay a workflow entry', () => {
    const entries = workflowFolderTree(['x', 'x/y.cwf']);

    assert.deepEqual(entries, [{ kind: 'workflow', uri: 'x', label: 'x' }]);
});

test('entries keep the order of the first appearance of their path', () => {
    const labels = workflowFolderTree(['z/a.cwf', 'z/b.cwf', 'b/a.cwf', 'b/b.cwf']).map(entry => (entry as FolderEntry).label);

    assert.deepEqual(labels, ['z', 'b']);
});
