/**
 * Tab label of a node documentation panel.
 *
 * The label shows the display name the node registry provides. When the caller has no display name, the full node id
 * is shown as is: the id is an opaque string owned by the backend, so it is never split or shortened here.
 */
export function nodeDocsTitleLabel(nodeId: string, displayName?: string): string {
    const name = displayName?.trim();
    return `Docs: ${name ? name : nodeId}`;
}
