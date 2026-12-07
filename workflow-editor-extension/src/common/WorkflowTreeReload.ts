/**
 * Helpers for rebuilding the Workflow Runs folder tree when a further page of workflows is loaded.
 *
 * The API returns workflow URIs in sorted pages, so one folder is routinely split across two pages. Instead of
 * merging page-sized trees, the tree keeps every URI loaded so far and rebuilds the whole folder layout from them;
 * the layout then equals the one a single big page would give and every folder id is unique by construction.
 */

/** The part of a tree node the rebuild needs: its id, the flags to keep and its pre-built children. */
export interface RebuildableNode {
    id: string;
    expanded?: boolean;
    selected?: boolean;
    readonly children?: readonly RebuildableNode[];
}

/** The URIs loaded so far followed by those of the new page that are not loaded yet (order of first appearance). */
export function appendUniqueUris(loaded: readonly string[], page: readonly string[]): string[] {
    const seen = new Set(loaded);
    const result = [...loaded];
    for (const uri of page) {
        if (!seen.has(uri)) {
            seen.add(uri);
            result.push(uri);
        }
    }
    return result;
}

/**
 * Carries the expanded and selected state of the previous nodes over to the rebuilt nodes that have the same id
 * (searching all levels). Folder ids are full paths, so a folder keeps its state even when a later page puts it under
 * a new parent folder (the new parent starts collapsed). Only expandable rebuilt nodes (those that have an
 * `expanded` flag) take over `expanded`. Mutates `rebuilt`.
 */
export function carryTreeState(previous: readonly RebuildableNode[], rebuilt: readonly RebuildableNode[]): void {
    const expandedIds = new Set<string>();
    const selectedIds = new Set<string>();
    const collect = (nodes: readonly RebuildableNode[]): void => {
        for (const node of nodes) {
            if (node.expanded) { expandedIds.add(node.id); }
            if (node.selected) { selectedIds.add(node.id); }
            collect(node.children ?? []);
        }
    };
    const apply = (nodes: readonly RebuildableNode[]): void => {
        for (const node of nodes) {
            if (node.expanded !== undefined && expandedIds.has(node.id)) { node.expanded = true; }
            if (node.selected !== undefined && selectedIds.has(node.id)) { node.selected = true; }
            apply(node.children ?? []);
        }
    };
    collect(previous);
    apply(rebuilt);
}
