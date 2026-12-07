/**
 * The range of workflow format versions this workbench supports, both ends inclusive. The format version is the shape
 * of a `.cwf` file and of the workflow the platform accepts. It is not an edit counter; it changes only when the
 * platform changes that layout.
 *
 * A file whose `version` is inside the range opens and keeps its own version when saved and when sent to the
 * platform. A file outside the range is refused, never rewritten. A new file, and a file without a `version`, gets
 * the maximum, the newest format the workbench writes.
 */
export const WORKFLOW_SUPPORTED_VERSION_MIN = 1;
export const WORKFLOW_SUPPORTED_VERSION_MAX = 1;
