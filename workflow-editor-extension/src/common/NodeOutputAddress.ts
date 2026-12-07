// Whether a stored node-output reference points at a readable remote location. Pure (no DOM, no Theia, no
// generated client), so it is unit-tested with plain node (see NodeOutputAddress.spec.ts).
//
// A node and output id are no longer recovered from this string: the component tree already holds them (the run
// viewer's selected node and the selected output port) and passes them down explicitly to the data service. This
// helper only confirms the value is a well-formed stored reference rather than an error string or some other shape,
// so the table view can show its "no readable location" message without making a request that would fail.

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
 * Whether a value is a stored output reference the api-server can read: a string starting with `{remote}` whose
 * path after the prefix has exactly the four segments `<run folder>/<nodeId>/<execution folder>/output.<port>.<ext>`,
 * with no empty or dot-only segment and a file name of that form.
 *
 * Returns `false` for anything that is not such a reference: a non-string (for example the error object of a failed
 * node), an error message stored instead of a reference, a value without the `{remote}` prefix, a reference with a
 * different number of segments, or one whose file name is not `output.<port>.<ext>`.
 */
export function isReadableOutputReference(storedReference: unknown): boolean {
    if (typeof storedReference !== 'string' || !storedReference.startsWith(REMOTE_PREFIX)) {
        return false;
    }
    const segments = storedReference.slice(REMOTE_PREFIX.length).split('/');
    if (segments.length !== STORED_PATH_SEGMENT_COUNT || segments.some(isUnusableSegment)) {
        return false;
    }
    const fileName = segments[segments.length - 1];
    const outputId = OUTPUT_FILE_NAME.exec(fileName)?.[1];
    if (outputId === undefined || isUnusableSegment(outputId)) {
        return false;
    }
    return true;
}
