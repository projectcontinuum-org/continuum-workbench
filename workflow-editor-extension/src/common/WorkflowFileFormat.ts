/**
 * The text of a `.cwf` file: the workflow together with the editor's partial-run results.
 *
 * ```json
 * { "nodeToOutputsMap": { "<nodeId>": { "fingerprint", "status", "runId", "runData", "outputs": { "<port>": {...} } } },
 *   "workflow": { ...the workflow model... } }
 * ```
 *
 * Writing always uses this wrapped form. Reading also accepts the older form, where the whole file is the workflow
 * (files written by earlier versions, by other tools or by the workflow builder), which simply has no results. Other
 * top-level keys are ignored. The results are a convenience: whatever is wrong with them (not an object, an entry of
 * the wrong shape, a definition that changed since) only costs those results, never the workflow.
 *
 * A stored result is trusted again only as the editor trusts one during a session: its node and everything upstream
 * still has the fingerprint it was stored with, and no result stands on top of an ancestor without one.
 */

import { nodeFingerprints, type FingerprintGraph } from './NodeFingerprint';
import { cacheHasResult, nodesWithResultlessAncestor } from './RunResultInvariant';
import { emptyCache, hasReusableOutputs, type CacheEntry, type NodeOutputs, type PartialRunCache } from './PartialRunCache';

export interface ParsedWorkflowFile {
    /** The workflow model as stored (the whole file for the older form). */
    workflow: any;
    /** The stored results exactly as found, unchecked; `undefined` when the file has none. */
    storedRunCache: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Splits the file text into the workflow and the stored results. Throws on text that is not JSON, like `JSON.parse`. */
export function parseWorkflowFile(content: string): ParsedWorkflowFile {
    const raw = JSON.parse(content);
    // A workflow always has `nodes`; a file that has a `workflow` object and no `nodes` is the wrapped form.
    if (isPlainObject(raw) && isPlainObject(raw.workflow) && raw.nodes === undefined) {
        return { workflow: raw.workflow, storedRunCache: raw.nodeToOutputsMap };
    }
    return { workflow: raw, storedRunCache: undefined };
}

/** Whether the entry is a result the editor could reuse; the shape of untrusted stored data is checked here. */
function readEntry(value: unknown): CacheEntry | undefined {
    if (!isPlainObject(value)) return undefined;
    const { fingerprint, status, runId, runData, outputs } = value;
    if (typeof fingerprint !== 'string' || fingerprint === '') return undefined;
    if (status !== 'SUCCESS' && status !== 'WARNING') return undefined;
    // Without the run it came from, the output viewer could not open it and a Play must not send it.
    if (typeof runId !== 'string' || runId === '') return undefined;
    if (!isPlainObject(outputs) || !Object.values(outputs).every(isPlainObject)) return undefined;
    if (!hasReusableOutputs(outputs as NodeOutputs)) return undefined;
    return {
        fingerprint,
        status,
        runId,
        runData: isPlainObject(runData) ? runData : undefined,
        outputs: outputs as NodeOutputs,
    };
}

/**
 * Keeps the entries that are valid for the graph: the fingerprint matches, and the closure rule holds (dropping an
 * entry can orphan a later one, so this repeats until nothing changes).
 */
export function trustedCache(cache: PartialRunCache, graph: FingerprintGraph): PartialRunCache {
    const fingerprints = nodeFingerprints(graph);
    const entries = new Map([...cache.entries].filter(([id, entry]) => entry.fingerprint === fingerprints.get(id)));
    for (let dropped = true; dropped;) {
        dropped = false;
        for (const id of nodesWithResultlessAncestor(graph, cacheHasResult({ entries }, graph))) {
            dropped = entries.delete(id) || dropped;
        }
    }
    return entries.size === 0 ? emptyCache : { entries };
}

/** The results to start an editor with: what the file stored, as far as it still matches the workflow. Never throws. */
export function restoreRunCache(stored: unknown, graph: FingerprintGraph): PartialRunCache {
    if (!isPlainObject(stored)) return emptyCache;
    try {
        const entries = new Map<string, CacheEntry>();
        for (const [nodeId, value] of Object.entries(stored)) {
            const entry = readEntry(value);
            if (entry) entries.set(nodeId, entry);
        }
        return trustedCache({ entries }, graph);
    } catch {
        return emptyCache;
    }
}

/** The text to write: the workflow and the results that are still valid for it (an edited or reset node has none). */
export function serializeWorkflowFile(workflow: FingerprintGraph & object, cache: PartialRunCache): string {
    const trusted = trustedCache(cache, workflow);
    const nodeToOutputsMap = Object.fromEntries(trusted.entries);
    return JSON.stringify({ nodeToOutputsMap, workflow }, null, 4);
}
