/**
 * How a node documentation panel is opened, as plain data: what the Node Explorer passes to the opener and what the
 * opener turns it into for the widget. Kept free of Theia types so the whole chain can be unit-tested.
 */

/** What the caller of the opener may say about the panel. */
export interface NodeDocsOpenParams {
    /** Display name of the node (from the node registry), shown in the tab title. */
    displayName?: string;
    /** Open as a replaceable preview tab (the default) or as a pinned one. */
    preview?: boolean;
}

/** What the documentation widget needs to show a node. */
export interface NodeDocsWidgetParams {
    nodeId: string;
    displayName?: string;
    preview: boolean;
}

/** The open parameters the Node Explorer passes for one of its nodes. */
export function nodeDocsOpenParams(displayName: string | undefined): NodeDocsOpenParams {
    return { displayName };
}

/**
 * The node id carried by a `continuum-node-docs://<nodeId>` URI: the authority, or the path without its leading slash
 * when a URI parser moved the id into the path.
 */
export function nodeIdOfDocsUri(authority: string, path: string): string {
    return authority || path.replace(/^\//, '');
}

/** The widget parameters for a documentation URI and the caller's open parameters. */
export function nodeDocsWidgetParams(uri: { authority: string; path: string }, params?: NodeDocsOpenParams): NodeDocsWidgetParams {
    return {
        nodeId: nodeIdOfDocsUri(uri.authority, uri.path),
        displayName: params?.displayName,
        preview: params?.preview ?? true,
    };
}
