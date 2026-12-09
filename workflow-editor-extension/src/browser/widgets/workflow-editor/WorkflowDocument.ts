import { IWorkflow } from "@continuum/core";
import { DisposableCollection, Emitter, Event, MaybePromise, URI } from "@theia/core";
import { SaveOptions, Saveable } from "@theia/core/lib/browser";
import { RemoteFileSystemProvider } from "@theia/filesystem/lib/common/remote-file-system-provider";
import { emptyCache, type PartialRunCache } from "../../../common/PartialRunCache";
import { serializeWorkflowFile } from "../../../common/WorkflowFileFormat";
import { adoptRefreshedBaseline } from "../../../common/WorkflowBaseline";

export default class WorkflowDocument implements Saveable {
    protected originalWorkflow?: IWorkflow;
    protected unsavedWorkflow?: IWorkflow;
    /** The file text last loaded or saved, so a change event for that same text can be ignored. */
    syncedContent?: string;
    protected readonly toDispose = new DisposableCollection();
    protected readonly onChangeEventEmitter = new Emitter<void>();
    public readonly onContentChanged = new Emitter<void>().event;
    _dirty: boolean = false;
    onDirtyChanged: Event<void> = this.onChangeEventEmitter.event;
    autoSave: "off" | "afterDelay" | "onFocusChange" | "onWindowChange" = 'off';

    /**
     * Set while the file on disk is in a format this workbench refuses to open: whatever the editor holds must not
     * overwrite it. Cleared once the file can be read again.
     */
    protected saveBlockedReason?: string;
    /** Called with the reason when a save is attempted while saving is blocked. */
    onSaveBlocked?: (reason: string) => void;

    constructor(
        protected readonly remoteFileSystemProvider: RemoteFileSystemProvider,
        protected readonly resourceUri: URI
    ) {}

    /** The partial-run results written next to the workflow; they are not part of the workflow, so they never mark it edited. */
    protected runCache: PartialRunCache = emptyCache;

    blockSaving(reason: string): void {
        this.saveBlockedReason = reason;
    }

    allowSaving(): void {
        this.saveBlockedReason = undefined;
    }

    /** Replaces the results the next write stores. Does not write and does not mark the document changed. */
    setRunCache(cache: PartialRunCache): void {
        this.runCache = cache;
    }

    /**
     * Writes the saved workflow with the current results, so a finished run (or a Reset) survives closing the editor
     * without a manual save. Skipped while the workflow holds unsaved edits (they are not saved behind the user's
     * back; the results go out with their save), while saving is blocked and for a workflow never saved. The
     * workflow part is the saved one, so this never changes what the document counts as edited.
     */
    persistRunCache(): void {
        if (this.saveBlockedReason || !this.originalWorkflow || this.hasUnsavedEdits()) {
            return;
        }
        this.write(this.originalWorkflow);
    }

    protected write(workflow: IWorkflow): void {
        this.syncedContent = serializeWorkflowFile(workflow, this.runCache);
        this.remoteFileSystemProvider.writeFile(this.resourceUri, new TextEncoder().encode(this.syncedContent), {create: true, overwrite: true})
            .catch((error: unknown) => console.error("Unable to write the workflow file", error));
    }

    setUnsavedWorkflow(wf?: IWorkflow) {
        if(JSON.stringify(this.originalWorkflow) != JSON.stringify(wf)) {
            this.unsavedWorkflow = wf;
            this.setDirty(true);
        }
    }

    /**
     * Takes nodes whose registry definitions were just refreshed as the baseline, so the refresh alone does not make the
     * document edited and writes nothing. When the user already has real unsaved edits nothing is adopted: the refreshed
     * nodes then travel with those edits and the next save.
     */
    adoptRefreshedNodes(nodes: IWorkflow['nodes']): void {
        const adopted = adoptRefreshedBaseline(
            { original: this.originalWorkflow, unsaved: this.unsavedWorkflow, hasUnsavedEdits: this.hasUnsavedEdits() },
            nodes,
        );
        if (adopted !== 'unchanged') {
            this.originalWorkflow = adopted.original;
            this.unsavedWorkflow = adopted.unsaved;
        }
    }

    /** Makes wf the saved state, as loaded from content (the file text). */
    reset(wf: IWorkflow, content: string) {
        this.originalWorkflow = wf;
        this.unsavedWorkflow = undefined;
        this.syncedContent = content;
        this.setDirty(false);
    }

    get dirty(): boolean {
        return this._dirty;
    }

    /**
     * True when there are unsaved changes beyond what React Flow sets on its own when it shows a workflow
     * (measured node sizes, selection), so a file written by another tool is not reported as edited.
     */
    hasUnsavedEdits(): boolean {
        return this.dirty && WorkflowDocument.withoutViewState(this.unsavedWorkflow) != WorkflowDocument.withoutViewState(this.originalWorkflow);
    }

    protected static withoutViewState(wf?: IWorkflow): string | undefined {
        const omit = (item: object, keys: string[]) => {
            const copy: { [key: string]: unknown } = { ...item };
            keys.forEach(key => delete copy[key]);
            return copy;
        };
        return wf && JSON.stringify({
            ...wf,
            nodes: wf.nodes.map(node => omit(node, ['width', 'height', 'selected', 'dragging', 'positionAbsolute'])),
            edges: wf.edges.map(edge => omit(edge, ['selected']))
        });
    }

    setDirty(value: boolean) {
        if(this._dirty != value) {
            this._dirty = value;
            this.onChangeEventEmitter.fire();
        }
    }

    save(options?: SaveOptions | undefined): MaybePromise<void> {
        if (this.saveBlockedReason) {
            this.onSaveBlocked?.(this.saveBlockedReason);
            return;
        }
        return new Promise((resolve)=>{
            if(this.unsavedWorkflow != undefined) {
                console.log("Saving ", options, this.unsavedWorkflow);
                this.originalWorkflow = this.unsavedWorkflow;
                this.write(this.originalWorkflow);
                this.setDirty(false);
            }
            resolve();
        });
    }

    createSnapshot(): Saveable.Snapshot {
        const workflow = this.unsavedWorkflow ?? this.originalWorkflow;
        const content = workflow ? serializeWorkflowFile(workflow, this.runCache) : '{}';
        return { value: content };
    }

    async revert(options?: Saveable.RevertOptions | undefined): Promise<void> {
        if (!options?.soft) {
            this.unsavedWorkflow = undefined;
        }
        this.setDirty(false);
    }
}