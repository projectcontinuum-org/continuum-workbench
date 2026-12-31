/**
 * Pure helpers for the run viewer's per-node affordances: whether a node has viewable outputs in a
 * run snapshot, and the read-only Node Settings dialog props built from a snapshot node.
 *
 * These helpers live in `src/common` so they are covered by `tsconfig.test.json` specs. They import
 * only types from `@continuum/core` (erased at compile time) and the `LOOP_NODE_MODEL` constant from
 * `./LoopTopology`, so they have no runtime dependency on the browser tree or on `@continuum/core`.
 */

import type { IBaseNodeData, INodeToOutputsMap } from '@continuum/core';
import type { JsonSchema, UISchemaElement } from '@jsonforms/core';
import type { IRetryOptions } from '@continuum/core';
import { LOOP_NODE_MODEL } from './LoopTopology';

/**
 * Structural subset of `NodeDialogProps` the run viewer uses for its read-only settings dialog.
 * Defined here in `src/common` (not imported from the browser tree) so the helper and its spec can
 * be type-checked and run under node:test without pulling the browser tree into the test compile.
 */
export interface ReadOnlyNodeDialogProps {
    open: boolean;
    readOnly: boolean;
    onClose: () => void;
    onSave: () => void;
    initialData: Record<string, unknown>;
    dataSchema: JsonSchema;
    uiSchema: UISchemaElement;
    initialRetryOptions: IRetryOptions;
    isLoop: boolean;
}

/**
 * Whether a node has at least one viewable output in the run's output map.
 *
 * Mirrors the run viewer's existing double-click guard (`nodeToOutputsMap[clickedNode.id] ? ... : null`)
 * and the editor's `hasOutputs` rule: a node is shown the View-outputs button only when its entry in
 * the map holds at least one output key.
 */
export function nodeHasViewableOutputs(nodeId: string, nodeToOutputsMap: INodeToOutputsMap): boolean {
    return Object.keys(nodeToOutputsMap[nodeId] ?? {}).length > 0;
}

/**
 * Build the read-only Node Settings dialog props from a snapshot node's data.
 *
 * The dialog opens with all fields read-only (`readOnly: true`, `open: true`), the node's own
 * properties and schemas from the run snapshot, and no-op `onSave`. The caller wires `onClose`
 * (typically to clear the dialog state). For a loop node, retry options are empty (loops have no
 * retry policy tab). The result deliberately omits `validationWorkflow`, `validationNodeId` and
 * `flowVariableOutputs`, so the loop condition validator no-ops (`useConditionValidation` returns
 * `not-checked` when `workflow`/`loopId` are absent) and no server validate call fires from the
 * read-only viewer.
 */
export function buildReadOnlyNodeDialogProps(nodeData: IBaseNodeData, nodeId: string): ReadOnlyNodeDialogProps {
    const isLoop = nodeData.nodeModel === LOOP_NODE_MODEL;
    return {
        open: true,
        readOnly: true,
        onClose: () => {},
        onSave: () => {},
        initialData: nodeData.properties ?? {},
        dataSchema: nodeData.propertiesSchema ?? {},
        uiSchema: nodeData.propertiesUISchema,
        initialRetryOptions: isLoop ? {} : (nodeData.retryOptions ?? {}),
        isLoop,
    };
}
