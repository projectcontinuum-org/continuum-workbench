/**
 * The children of a tree node after "Load more": the nodes already shown without the "Load more" row that was
 * clicked, followed by the next page's nodes (which end with a new "Load more" row when more pages remain).
 *
 * A node whose id is already shown is not added again: when runs arrive between two page requests the next page can
 * repeat the last run of the previous one, and two rows with one id would break the tree view.
 */
export function appendPage<T extends { id: string }>(existing: readonly T[], loadMoreId: string, incoming: readonly T[]): T[] {
    const kept = existing.filter(node => node.id !== loadMoreId);
    const seen = new Set(kept.map(node => node.id));
    const added = incoming.filter(node => {
        if (seen.has(node.id)) {
            return false;
        }
        seen.add(node.id);
        return true;
    });
    return [...kept, ...added];
}
