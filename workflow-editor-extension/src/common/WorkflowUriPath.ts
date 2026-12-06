/**
 * Folder path of a run's `workflowUri` in the Workflow Runs tree.
 *
 * A run's `workflowUri` is the workflow's name, a workspace-relative path such as `examples/text-cleanup.cwf`. It is
 * split on `/` and nothing else: it is never parsed as a URL, so a name with a colon (`a:b/c.cwf`) keeps all its
 * segments instead of being read as a scheme.
 */
export function workflowUriSegments(workflowUri: string): string[] {
    return workflowUri.split('/').filter(segment => segment.length > 0);
}
