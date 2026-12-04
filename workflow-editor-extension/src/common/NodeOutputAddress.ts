// Where a node output is read from, as the api-server's node output endpoint takes it. Pure (no DOM, no Theia, no
// generated client), so it is unit-tested with plain node (see NodeOutputAddress.spec.ts); DataService.ts is the thin
// fetch wrapper that sends the address.

/** The path parameters of `GET /api/v1/data/{workflowId}/nodes/{nodeId}/outputs/{outputId}`. */
export interface NodeOutputAddress {
    workflowId: string;
    nodeId: string;
    outputId: string;
}

/** Prefix the worker puts in front of every stored output reference. */
const REMOTE_PREFIX = '{remote}';

/**
 * Segment count of a stored reference after the prefix:
 * `<run folder>/<nodeId>/<execution folder>/output.<port>.<ext>` (every node execution writes to its own folder).
 */
const STORED_PATH_SEGMENT_COUNT = 4;

/** `output.<port>.<ext>`. The port may contain dots, so it runs up to the last dot (the extension). */
const OUTPUT_FILE_NAME = /^output\.(.+)\.([^.]+)$/;

/** A segment that cannot be sent as one URL path segment (see `requirePathSegment` in SafeEncoding.ts). */
function isUnusableSegment(segment: string): boolean {
    return segment === '' || segment === '.' || segment === '..';
}

/**
 * Turns a run's workflow id and one stored output reference (the `data` of a port in the run's outputs) into the
 * address the node output endpoint takes. A reference is always
 * `{remote}<run folder>/<nodeId>/<execution folder>/output.<port>.<ext>`: every node execution writes to its own
 * folder. The execution folder is not part of the address: the api-server finds it from the run record itself.
 *
 * The workflow id always comes from the caller (the execution being viewed), never from the reference: the run folder
 * in the reference is the worker's storage detail, and runs stored before platform 0.0.23 have a Temporal run id there
 * instead of the workflow id. Reading that segment would address the wrong run.
 *
 * Returns `undefined` when there is nothing addressable: an empty workflow id, a value that is not a string (for
 * example the error object of a failed node), a string that is not a stored reference (an error message), or a
 * reference that does not have the shape above (a different number of segments, an empty or dot-only segment, or a
 * file name that is not `output.<port>.<ext>`).
 */
export function nodeOutputAddress(workflowId: string, storedReference: unknown): NodeOutputAddress | undefined {
    if (isUnusableSegment(workflowId) || typeof storedReference !== 'string' || !storedReference.startsWith(REMOTE_PREFIX)) {
        return undefined;
    }
    const segments = storedReference.slice(REMOTE_PREFIX.length).split('/');
    if (segments.length !== STORED_PATH_SEGMENT_COUNT || segments.some(isUnusableSegment)) {
        return undefined;
    }
    const nodeId = segments[1];
    const fileName = segments[segments.length - 1];
    const outputId = OUTPUT_FILE_NAME.exec(fileName)?.[1];
    if (outputId === undefined || isUnusableSegment(outputId)) {
        return undefined;
    }
    return { workflowId, nodeId, outputId };
}
