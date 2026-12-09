import '@fontsource/roboto/300.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';

import { Message, Navigatable, OpenerService, ReactWidget, SaveableSource, StatefulWidget, Widget } from '@theia/core/lib/browser';
import { ReactNode } from "react";
import React, { useEffect } from "react";
import { Disposable, MessageService, UNTITLED_SCHEME, URI } from "@theia/core";
import { RemoteFileSystemProvider } from '@theia/filesystem/lib/common/remote-file-system-provider';
import { FileChangeType } from '@theia/filesystem/lib/common/files';
import { INodeRepoTreeItem, IWorkflow, Workflow, WORKFLOW_SUPPORTED_VERSION_MAX, WORKFLOW_SUPPORTED_VERSION_MIN } from '@continuum/core';
import WorkflowEditor, { WorkflowEditorRef } from '../../components/workflow-editor/WorkflowEditor';
import WorkflowEditorErrorBoundary from '../../components/workflow-editor/WorkflowEditorErrorBoundary';
import { ThemeProvider } from '@mui/material/styles';
import { Node, Edge, ReactFlowInstance, ReactFlowProvider, useReactFlow } from 'reactflow';
import { DraggableEvent } from 'react-draggable';
import { CssBaseline } from '@mui/material';
import {Experimental_CssVarsProvider as CssVarsProvider, experimental_extendTheme} from "@mui/material"
import { useMUIThemeStore } from '../../store/MUIThemeStore';
import { toCssVarsThemeOptions } from '../../theme/CssVarsThemeOptions';
import WorkflowDocument from './WorkflowDocument';
import { FileDialogService } from '@theia/filesystem/lib/browser';
import ContinuumNodeDialog from '../../dialog/node-dialog/ContinuumNodeDialog';
import { ContextMenuRenderer } from '@theia/core/lib/browser/context-menu-renderer';
import { ContextKeyService, ContextKey } from '@theia/core/lib/browser/context-key-service';
import { WORKFLOW_EDITOR_CONTEXT_MENU } from '../../menu/WorkflowEditorContextMenu';
import { WorkflowClipboardService } from '../../service/WorkflowClipboardService';
import { isSupportedVersion, SupportedVersionRange, unsupportedFileVersionReason, UnsupportedWorkflowVersionError, workflowVersionOrDefault } from '../../../common/WorkflowFileVersion';
import { decideReload, ParseOutcome } from '../../../common/WorkflowReloadDecision';
import UnsupportedWorkflowNotice from '../../components/workflow-editor/UnsupportedWorkflowNotice';
import { findDropTarget, LOOP_NODE_MODEL, orderParentFirst, toRelativePosition } from '../../../common/LoopTopology';
import { LoopDeleteChoice } from '../../../common/LoopCanvasOperations';
import { preparePaste } from '../../../common/PasteHandler';
import { LOCKED_ACTION_MESSAGE } from '../../../common/EditorLock';
import { failureToastText } from '../../../common/FailureToast';
import WorkflowNodeDefinitionRefresher from '../../service/WorkflowNodeDefinitionRefresher';
import { openWarning } from '../../../common/NodeDefinitionRefresh';
import { decideAfterLookup } from '../../../common/ReloadAfterLookup';
import { parseWorkflowFile, restoreRunCache } from '../../../common/WorkflowFileFormat';
import { emptyCache, PartialRunCache } from '../../../common/PartialRunCache';
import { targetsOfAddedEdges } from '../../../common/EdgeDeletion';

/** How long opening or reloading waits for one definition lookup before falling back to the saved definition. */
const DEFINITION_LOOKUP_TIMEOUT_MS = 5000;
const SUPPORTED_VERSIONS: SupportedVersionRange = { min: WORKFLOW_SUPPORTED_VERSION_MIN, max: WORKFLOW_SUPPORTED_VERSION_MAX };

export const WorkflowEditorWidgetOptions = Symbol('WorkflowEditorWidgetOptions');
export interface WorkflowEditorWidgetOptions {
    uri: string
    /**
     * An action to run once the workflow has loaded, used when opening the editor from outside
     * (e.g. the Workflow Runs tree's context menu) to chain an action onto the open. Set via the
     * opener options and applied after `loadFileContent`. Only fires once on first load.
     */
    pendingAction?: { type: 'schedule'; tab: 0 | 1 } | { type: 'run' }
}

export default class WorkflowEditorWidget extends ReactWidget implements Navigatable, StatefulWidget, SaveableSource {
    static readonly ID = 'continuum-workflow-editor:widget';
    protected _uri: URI;
    protected workflow?: IWorkflow;
    /** Partial-run results restored from the file (or last reported by the editor), handed to the editor when it mounts. */
    protected runCache: PartialRunCache = emptyCache;
    protected reactFlow: ReactFlowInstance;
    protected maxNodeId = 1;
    protected containerRef = React.createRef<HTMLElement>();
    protected workflowDocument: WorkflowDocument;
    protected workflowEditorFocusKey: ContextKey<boolean>;
    protected workflowEditorRef = React.createRef<WorkflowEditorRef>();
    protected pendingSelectedNodeId?: string;
    /** The node last right-clicked; kept after the menu closes so a chosen entry can still act on it. */
    protected contextNodeId?: string;
    protected history: { nodes: Node[], edges: Edge[] }[] = [];
    protected historyIndex = -1;
    protected isUndoRedoAction = false;
    protected static readonly MAX_HISTORY_SIZE = 50;
    protected lastMousePosition: { x: number, y: number } = { x: 0, y: 0 };
    protected editorKey = 0;
    protected reloadTimer?: ReturnType<typeof setTimeout>;
    protected reloadPromptOpen = false;
    /** Counts reloads so that a slower, older one cannot replace the result of a newer one. */
    protected reloadGeneration = 0;
    /** Why the file was refused (unsupported format version), shown in place of the editor when nothing is loaded. */
    protected unsupportedReason?: string;
    /** The refused file text last reported, so repeated change events for the same text do not repeat the error. */
    protected refusedContent?: string;

    protected handleTopologyError = (message: string): void => {
        this.messageService.error(message);
    }

    protected handleLoopDeleteChoice = async (loopCount: number): Promise<LoopDeleteChoice | undefined> => {
        const subject = loopCount === 1 ? 'this Loop' : `these ${loopCount} Loops`;
        const action = await this.messageService.warn(
            `Delete ${subject}? Choose whether to remove its members or keep them on the canvas.`,
            'Delete members',
            'Keep members',
            'Cancel',
        );
        if (action === 'Delete members') return 'delete-members';
        if (action === 'Keep members') return 'keep-members';
        return undefined;
    }

    constructor(
        private readonly options: Required<Omit<WorkflowEditorWidgetOptions, 'pendingAction'>> & { pendingAction?: WorkflowEditorWidgetOptions['pendingAction'] } & Widget.IOptions,
        protected readonly remoteFileSystemProvider: RemoteFileSystemProvider,
        protected readonly fileDialogService: FileDialogService,
        protected readonly messageService: MessageService,
        protected readonly continuumNodeDialog: ContinuumNodeDialog,
        protected readonly contextMenuRenderer: ContextMenuRenderer,
        protected readonly contextKeyService: ContextKeyService,
        protected readonly clipboardService: WorkflowClipboardService,
        protected readonly openerService: OpenerService
    ) {
        super(options);
        this._uri = new URI(options.uri);
        console.log("WorkflowEditorWidget Constructing ", options);
        this.workflowDocument = new WorkflowDocument(remoteFileSystemProvider, this._uri);
        this.workflowDocument.onSaveBlocked = reason => this.messageService.error(reason);
        this.workflowEditorFocusKey = this.contextKeyService.createKey('workflowEditorFocus', false);

        // Add focus/blur event listeners to properly track focus state
        this.node.tabIndex = 0; // Make the widget focusable
        this.node.addEventListener('focusin', this.handleFocusIn);
        this.node.addEventListener('focusout', this.handleFocusOut);
        this.node.addEventListener('mousemove', this.handleMouseMove);

        this.loadFileContent();
        this.watchFile();
    }

    protected handleFocusIn = (): void => {
        this.workflowEditorFocusKey.set(true);
    }

    protected handleFocusOut = (event: FocusEvent): void => {
        // Only set to false if focus is leaving the widget entirely
        if (!this.node.contains(event.relatedTarget as HTMLElement)) {
            this.workflowEditorFocusKey.set(false);
        }
    }

    protected handleMouseMove = (event: MouseEvent): void => {
        this.lastMousePosition = { x: event.clientX, y: event.clientY };
    }

    async loadFileContent() {
        if(this._uri.scheme != UNTITLED_SCHEME) {
            this.remoteFileSystemProvider.readFile(this._uri).then(async (bytesArray)=>{
                if (bytesArray.length > 0) {
                    const content = new TextDecoder().decode(bytesArray);
                    try {
                        const parsed = await this.withFreshDefinitions(await this.parseWorkflow(content));
                        this.workflow = parsed.workflow;
                        this.runCache = parsed.runCache;
                        this.workflowDocument.reset(this.workflow, content);
                        this.workflowDocument.setRunCache(this.runCache);
                    } catch(ex) {
                        if (ex instanceof UnsupportedWorkflowVersionError) {
                            this.refuseFile(ex.message, content);
                            return;
                        }
                        this.messageService.error("Unable to open workflow");
                        console.error("Unable to open workflow", ex);
                    }
                } else {
                    this.messageService.info("New workflow created!");
                    console.log(`Create new workflow "${this._uri.path.name}"`);
                    this.workflow = await this.createNewWorkflow(this._uri, this._uri.path.name);
                    this.workflowDocument.setUnsavedWorkflow(this.workflow);
                }
                console.log("Received file", this.workflow);
                this.updateMaxNodeId();
                // Initialize history with the loaded state
                this.initializeHistory();
                this.update();
                this.applyPendingAction();
            });
        } else {
            this.workflow = await this.createNewWorkflow(this._uri, UNTITLED_SCHEME);
            this.workflowDocument.setUnsavedWorkflow(this.workflow);
            // Initialize history with the new empty state
            this.initializeHistory();
            this.update();
            this.applyPendingAction();
        }
    }

    /**
     * Apply a one-shot `pendingAction` (set via opener options) after the workflow loads.
     * Cleared after firing so a later reload or visibility toggle never re-triggers it.
     */
    protected applyPendingAction(): void {
        const action = (this.options as WorkflowEditorWidgetOptions).pendingAction;
        if (!action) {
            return;
        }
        (this.options as WorkflowEditorWidgetOptions).pendingAction = undefined;
        // Defer until the React editor (and its ref) has mounted from `this.update()`.
        setTimeout(() => {
            if (action.type === 'schedule') {
                if (action.tab === 1) {
                    this.openManageSchedulesDialog();
                } else {
                    this.openScheduleDialog();
                }
            } else if (action.type === 'run') {
                this.runWorkflow();
            }
        }, 0);
    }

    /**
     * Parses the file content. The name always follows the file path, as the file may have been renamed or written by
     * another tool. A version inside the supported range is kept as the workflow's own; a file without a version
     * predates the field and gets the newest supported one. A numeric version outside the range is refused with an
     * UnsupportedWorkflowVersionError, because opening it would let a save silently rewrite it in another format.
     * Name and version are set in memory only: writing them back here would modify a file that tool may still be
     * writing. They reach the file with the next save. A workflow-level `id` in an old file is not read, so the next
     * save drops it. Pure: it shows nothing; the callers decide what the user sees.
     * The file is either the workflow itself or the workflow wrapped together with the partial-run results (see
     * WorkflowFileFormat). The results are restored only for nodes whose definition is unchanged; unreadable results
     * are ignored and never keep the workflow from opening.
     */
    protected async parseWorkflow(content: string): Promise<{ workflow: IWorkflow, runCache: PartialRunCache, storedRunCache: ReturnType<typeof parseWorkflowFile>['storedRunCache'] }> {
        const { workflow: raw, storedRunCache } = parseWorkflowFile(content);
        const refusal = unsupportedFileVersionReason(raw?.version, SUPPORTED_VERSIONS, this._uri.path.base);
        if (refusal) {
            throw new UnsupportedWorkflowVersionError(refusal);
        }
        const workflow = new Workflow(raw);
        workflow.version = workflowVersionOrDefault(raw.version, WORKFLOW_SUPPORTED_VERSION_MAX);
        workflow.name = this._uri.path.toString();
        return { workflow, runCache: restoreRunCache(storedRunCache, workflow), storedRunCache };
    }

    /**
     * Refreshes the embedded node definitions from the registry for a workflow that is about to be shown (open or
     * reload). Best effort: when a lookup fails the saved definition of that node is used and the user gets a
     * non-blocking warning. Nothing is written and the document is not marked edited (the caller makes the refreshed
     * workflow the document's baseline); the refreshed fields reach the file with the next ordinary save. Results are
     * restored against the refreshed definitions, so a node whose ports changed does not reuse a stale result.
     */
    protected async withFreshDefinitions(parsed: { workflow: IWorkflow, runCache: PartialRunCache, storedRunCache: ReturnType<typeof parseWorkflowFile>['storedRunCache'] }): Promise<{ workflow: IWorkflow, runCache: PartialRunCache }> {
        try {
            const result = await new WorkflowNodeDefinitionRefresher().refresh(parsed.workflow.nodes, 'best-effort', { timeoutMs: DEFINITION_LOOKUP_TIMEOUT_MS });
            const warning = openWarning(result.failures);
            if (warning) {
                this.messageService.warn(warning);
            }
            if (!result.changed) {
                return parsed;
            }
            const workflow = new Workflow({ ...parsed.workflow, nodes: result.nodes as IWorkflow['nodes'] } as IWorkflow);
            workflow.version = parsed.workflow.version;
            workflow.name = parsed.workflow.name;
            return { workflow, runCache: restoreRunCache(parsed.storedRunCache, workflow) };
        } catch (error) {
            console.error('Unable to refresh the node definitions', error);
            this.messageService.warn('The node definitions could not be refreshed; the saved ones are used.');
            return parsed;
        }
    }

    /**
     * The file is in a format this workbench cannot open. Nothing is loaded, the file is never written to (saving is
     * blocked, whatever an earlier layout restore put in the editor), and the user sees the reason in the pane and as
     * an error. The pending open action is dropped because there is no workflow to act on.
     */
    protected refuseFile(reason: string, content: string): void {
        this.refusedContent = content;
        this.unsupportedReason = reason;
        this.workflow = undefined;
        this.workflowDocument.blockSaving(reason);
        (this.options as WorkflowEditorWidgetOptions).pendingAction = undefined;
        this.messageService.error(reason);
        this.update();
    }

    /**
     * The file was changed on disk into a format this workbench cannot open while a workflow is shown. The workflow
     * stays (the user may have unsaved edits), but saving is blocked so it cannot overwrite the new file.
     */
    protected refuseChangedFile(reason: string, content: string): void {
        this.refusedContent = content;
        this.workflowDocument.blockSaving(reason);
        this.messageService.error(`${reason} The editor still shows the previous content; saving is disabled until the file can be read again.`);
    }

    protected clearRefusal(): void {
        this.refusedContent = undefined;
        this.unsupportedReason = undefined;
        this.workflowDocument.allowSaving();
    }

    protected updateMaxNodeId(): void {
        this.workflow?.nodes.forEach((node: Node) => {
            if (this.maxNodeId < parseInt(node.id)) {
                this.maxNodeId = parseInt(node.id);
            }
        });
    }

    /** Reloads the editor when the file is changed on disk by something else, such as an AI agent building it. */
    protected watchFile(): void {
        if (this._uri.scheme == UNTITLED_SCHEME) {
            return;
        }
        this.toDispose.push(this.remoteFileSystemProvider.watch(this._uri, { recursive: false, excludes: [] }));
        this.toDispose.push(this.remoteFileSystemProvider.onDidChangeFile(changes => {
            if (changes.some(change => change.type != FileChangeType.DELETED && this._uri.isEqual(change.resource))) {
                // One write can raise several events
                clearTimeout(this.reloadTimer);
                this.reloadTimer = setTimeout(() => this.reloadFromDisk(), 150);
            }
        }));
        this.toDispose.push(Disposable.create(() => clearTimeout(this.reloadTimer)));
    }

    protected async reloadFromDisk(): Promise<void> {
        let content: string;
        try {
            content = new TextDecoder().decode(await this.remoteFileSystemProvider.readFile(this._uri));
        } catch {
            return;
        }
        let workflow: IWorkflow | undefined;
        let runCache: PartialRunCache = emptyCache;
        let stored: Awaited<ReturnType<WorkflowEditorWidget['parseWorkflow']>>['storedRunCache'];
        let parseOutcome: ParseOutcome = 'ok';
        let refusalReason = '';
        try {
            ({ workflow, runCache, storedRunCache: stored } = await this.parseWorkflow(content));
        } catch (ex) {
            parseOutcome = ex instanceof UnsupportedWorkflowVersionError ? 'unsupported' : 'unreadable';
            refusalReason = ex instanceof UnsupportedWorkflowVersionError ? ex.message : '';
        }
        const decision = decideReload({
            content,
            syncedContent: this.workflowDocument.syncedContent,
            refusedContent: this.refusedContent,
            hasWorkflow: !!this.workflow,
            parseOutcome,
        });
        if (decision === 'clear-refusal') {
            this.clearRefusal();
            return;
        }
        if (decision === 'refuse-open') {
            this.refuseFile(refusalReason, content);
            return;
        }
        if (decision === 'refuse-keep') {
            this.refuseChangedFile(refusalReason, content);
            return;
        }
        if (decision === 'ignore' || !workflow) {
            return;
        }
        // Readable again (or still): saving is allowed and nothing is refused any more
        this.clearRefusal();
        if (this.workflowDocument.hasUnsavedEdits()) {
            // Several writes in a row must not stack prompts
            if (this.reloadPromptOpen) {
                return;
            }
            this.reloadPromptOpen = true;
            const action = await this.messageService.warn(
                `${this._uri.path.base} was changed on disk. Reload it and discard your unsaved changes?`,
                'Reload'
            );
            this.reloadPromptOpen = false;
            if (action == 'Reload') {
                // The file may have changed again while the prompt was open
                await this.workflowDocument.revert();
                await this.reloadFromDisk();
            }
            return;
        }
        console.log("Reloading workflow changed on disk", this._uri.toString());
        const generation = ++this.reloadGeneration;
        const syncedBefore = this.workflowDocument.syncedContent;
        const fresh = await this.withFreshDefinitions({ workflow, runCache, storedRunCache: stored });
        const after = decideAfterLookup({
            generation,
            currentGeneration: this.reloadGeneration,
            hasUnsavedEdits: this.workflowDocument.hasUnsavedEdits(),
            syncedBefore,
            syncedAfter: this.workflowDocument.syncedContent,
        });
        if (after === 'drop') {
            return;
        }
        if (after === 'rerun') {
            // The editor moved on while the definitions loaded: read the file again so the normal prompt decides.
            await this.reloadFromDisk();
            return;
        }
        workflow = fresh.workflow;
        runCache = fresh.runCache;
        this.workflow = workflow;
        this.runCache = runCache;
        this.workflowDocument.reset(workflow, content);
        this.workflowDocument.setRunCache(runCache);
        this.updateMaxNodeId();
        this.initializeHistory();
        // WorkflowEditor keeps its nodes and edges in state, so a new key mounts it again with the reloaded workflow
        this.editorKey++;
        this.update();
        // fitView only applies to the first mount, so fit the reloaded nodes once they are measured
        setTimeout(() => this.reactFlow?.fitView(), 100);
    }

    async createNewWorkflow(uri: URI, name: string): Promise<IWorkflow> {
        return new Workflow({
            version: WORKFLOW_SUPPORTED_VERSION_MAX,
            name: name,
            active: false,
            nodes:[],
            edges:[]
        });
    }
    
    async initLabel(): Promise<void> {
        this.id = `${WorkflowEditorWidget.ID}:${this.options.uri}`;
        this.title.label = this._uri.path.base;
        this.title.caption = this._uri.path.toString();
        this.title.iconClass = 'continuum continuum-widget workflow-file-icon fa fa-solid fa-diagram-project';
        this.title.closable = true;
        console.log("file Content", this.workflow);
        this.update();
    }

    protected onActivateRequest(message: Message): void {
        super.onActivateRequest(message)
        this.node.focus();
        this.workflowEditorFocusKey.set(true);
    }

    protected onAfterShow(msg: Message): void {
        super.onAfterShow(msg);
        this.workflowEditorFocusKey.set(true);
    }

    protected onBeforeHide(msg: Message): void {
        super.onBeforeHide(msg);
        this.workflowEditorFocusKey.set(false);
    }

    protected onAfterDetach(msg: Message): void {
        super.onAfterDetach(msg);
        this.workflowEditorFocusKey.set(false);
        // Clean up event listeners
        this.node.removeEventListener('focusin', this.handleFocusIn);
        this.node.removeEventListener('focusout', this.handleFocusOut);
        this.node.removeEventListener('mousemove', this.handleMouseMove);
    }

    protected onResize(msg: Widget.ResizeMessage): void {
        super.onResize(msg);
        console.log("resize", msg);
        this.update();
    }

    protected async onCloseRequest(msg: Message): Promise<void> {
        console.log("onCloseRequest");
        // await this.fileDialogService.showSaveDialog({
        //     title: CommonCommands.SAVE_AS.label!,
        //     filters: {}
        // });
        super.onCloseRequest(msg);
    }

    addNewNode(e: DraggableEvent, treeNode: INodeRepoTreeItem) {
        if (this.refuseWhileLocked()) return;
        console.log("Adding node !", this.options, treeNode);
        const boundingRect = this.node.getBoundingClientRect();
        console.log(boundingRect.left, boundingRect.width);
        if((e as MouseEvent).clientX < boundingRect.left ||
            (e as MouseEvent).clientX > boundingRect.right ||
            (e as MouseEvent).clientY < boundingRect.top ||
            (e as MouseEvent).clientY > boundingRect.bottom) {
                console.log("Ignoring drop!!");
                return;
        }
        const isLoop = treeNode.nodeInfo?.nodeModel === LOOP_NODE_MODEL;
        const absolutePosition = this.reactFlow.screenToFlowPosition({
            x: (e as MouseEvent).clientX - (isLoop ? 260 : 100),
            y: (e as MouseEvent).clientY - (isLoop ? 160 : 50),
        });
        const currentNodes = this.reactFlow.getNodes();
        const graph = { nodes: currentNodes, edges: this.reactFlow.getEdges() };
        const targetLoopId = findDropTarget({
            x: absolutePosition.x + (isLoop ? 260 : 100),
            y: absolutePosition.y + (isLoop ? 160 : 50),
        }, graph);

        this.maxNodeId = this.maxNodeId + 1;

        const newNode: Node = {
            id: this.maxNodeId.toString(),
            type: isLoop ? 'Loop' : 'BaseNode',
            position: toRelativePosition(absolutePosition, targetLoopId, graph),
            parentId: targetLoopId,
            ...(isLoop ? { width: 520, height: 320, style: { width: 520, height: 320 } } : {}),
            data: {
                ...treeNode.nodeInfo,
                ...(isLoop ? { collapsed: treeNode.nodeInfo?.collapsed ?? false } : {}),
            },
        };
        this.reactFlow.setNodes(nodes => orderParentFirst([...nodes, newNode]));
        setTimeout(() => this.onHistoryChange(), 0);
    }

    // Navigatable
    getResourceUri(): URI | undefined {
        return this._uri;
    }

    createMoveToUri(resourceUri: URI): URI | undefined {
        return resourceUri;
    }

    // StatefulWidget
    storeState(): object | undefined {
        console.log("storeState");
        return this._uri.scheme === UNTITLED_SCHEME ? undefined : this.workflow;
    }

    restoreState(oldState: object): void {
        console.log("restoreState", oldState);
        // Only a state in a supported format is usable: one from an older session (no version) or an unsupported format
        // must not become the workflow, because it would be validated and saved as is. The file load supplies it.
        if (!isSupportedVersion((oldState as IWorkflow)?.version, SUPPORTED_VERSIONS)) {
            return;
        }
        this.workflow = oldState as IWorkflow;
        this.update();
    }

    // SavableSource
    get saveable() {
        return this.workflowDocument;
    }

    onChange = (wf: IWorkflow) => {
        this.workflowDocument.setUnsavedWorkflow(wf);
        if(this.workflow && this.workflow.active != wf.active) {
            this.workflow.active = wf.active;
            this.workflowDocument.save();
        }
        this.workflow = wf;
    }

    // Initialize history with the current workflow state
    protected initializeHistory(): void {
        if (!this.workflow) return;
        this.history = [{ nodes: [...this.workflow.nodes], edges: [...this.workflow.edges] }];
        this.historyIndex = 0;
    }

    // Called when a significant change occurs (drag end, connect, delete)
    onHistoryChange = () => {
        if (!this.workflow || this.isUndoRedoAction) return;

        const currentState = { nodes: [...this.workflow.nodes], edges: [...this.workflow.edges] };
        const prevState = this.history[this.historyIndex];

        // Only add to history if there's an actual change
        if (!prevState ||
            JSON.stringify(prevState.nodes) !== JSON.stringify(currentState.nodes) ||
            JSON.stringify(prevState.edges) !== JSON.stringify(currentState.edges)) {

            // Remove any future history if we're not at the end
            this.history = this.history.slice(0, this.historyIndex + 1);

            // Add current state
            this.history.push(currentState);

            // Limit history size
            if (this.history.length > WorkflowEditorWidget.MAX_HISTORY_SIZE) {
                this.history.shift();
            } else {
                this.historyIndex++;
            }
        }
    }

    handleContextMenu = (event: React.MouseEvent, selectedNodeId?: string): void => {
        event.preventDefault();
        event.stopPropagation();
        // Store the selected node ID for use in hasSelectedNodes
        this.pendingSelectedNodeId = selectedNodeId;
        this.contextNodeId = selectedNodeId;
        this.contextMenuRenderer.render({
            menuPath: WORKFLOW_EDITOR_CONTEXT_MENU,
            anchor: { x: event.clientX, y: event.clientY },
            context: this.node,
            args: [this],
            onHide: () => { this.pendingSelectedNodeId = undefined; }
        });
    }

    // Command execution methods
    /** True while a run owns the editor. Commands that change the graph directly must check it before acting. */
    isEditorLocked(): boolean {
        return this.workflowEditorRef.current?.isLocked() ?? false;
    }

    protected refuseWhileLocked(): boolean {
        if (!this.isEditorLocked()) return false;
        this.messageService.warn(LOCKED_ACTION_MESSAGE);
        return true;
    }

    hasContextNodeOutputs(): boolean {
        return this.contextNodeId !== undefined && !!this.workflowEditorRef.current?.hasNodeOutputs(this.contextNodeId);
    }

    viewContextNodeOutputs(): void {
        if (this.contextNodeId !== undefined) this.workflowEditorRef.current?.openNodeOutputs(this.contextNodeId);
    }

    runWorkflow(): void {
        if (this.refuseWhileLocked()) return;
        this.workflowEditorRef.current?.runWorkflow();
    }

    openScheduleDialog(): void {
        this.workflowEditorRef.current?.openScheduleDialog(0);
    }

    openManageSchedulesDialog(): void {
        this.workflowEditorRef.current?.openScheduleDialog(1);
    }

    protected handleRunSuccess = async (workflowId: string): Promise<void> => {
        const action = await this.messageService.info(
            'Workflow started successfully.',
            'Open Viewer'
        );
        if (action === 'Open Viewer') {
            this.openWorkflowViewer(workflowId);
        }
    }

    protected handleRunFailure = (message: string): void => {
        // Not awaited: an error notification has no action to wait for, and must not block the editor.
        this.messageService.error(`Could not start the workflow. ${message}`);
    }

    /** A run settled or a node was reset: keep the results with the workflow, and write them when nothing else is unsaved. */
    protected handleRunCacheChange = (cache: PartialRunCache): void => {
        this.runCache = cache;
        this.workflowDocument.setRunCache(cache);
        this.workflowDocument.persistRunCache();
    }

    /** Refreshed definitions replace the editor's nodes before a run: the document adopts them without becoming edited. */
    protected handleDefinitionsRefreshed = (nodes: IWorkflow['nodes']): void => {
        this.workflowDocument.adoptRefreshedNodes(nodes);
    }

    protected handlePlayRejected = (message: string): void => {
        this.messageService.error(message);
    }

    protected handlePlayWarnings = (warnings: string[]): void => {
        warnings.forEach(warning => this.messageService.warn(warning));
    }

    protected handlePlayStopError = (message: string): void => {
        this.messageService.error(failureToastText('stop the run', message));
    }

    protected handleRunUnconfirmed = (message: string): void => {
        this.messageService.warn(message);
    }

    protected openWorkflowViewer(workflowId: string): void {
        const uri = new URI(`continuum-execution-watch://${workflowId}`);
        this.openerService.getOpener(uri).then(opener => {
            opener.open(uri, {
                execution: {
                    id: workflowId,
                    workflowId: workflowId,
                    status: 'SCHEDULED'
                }
            });
        });
    }

    openNodeSettings(): void {
        this.workflowEditorRef.current?.openNodeSettings();
    }

    hasSelectedNodes(): boolean {
        // Check pending selection first (for right-click selection)
        if (this.pendingSelectedNodeId !== undefined) {
            return true;
        }
        const nodes = this.reactFlow?.getNodes() ?? [];
        return nodes.some(n => n.selected);
    }

    /** True when a node or an edge is selected, so Delete has something to remove. */
    hasDeletableSelection(): boolean {
        return this.hasSelectedNodes() || (this.reactFlow?.getEdges() ?? []).some(e => e.selected);
    }

    copySelectedNodes(): void {
        if (!this.reactFlow) return;
        const selectedNodes = this.reactFlow.getNodes().filter(n => n.selected);
        const selectedNodeIds = selectedNodes.map(n => n.id);
        const selectedEdges = this.reactFlow.getEdges().filter(
            e => selectedNodeIds.includes(e.source) && selectedNodeIds.includes(e.target)
        );
        this.clipboardService.copy(selectedNodes, selectedEdges);
    }

    cutSelectedNodes(): void {
        if (this.refuseWhileLocked()) return;
        this.copySelectedNodes();
        this.deleteSelectedNodes();
    }

    pasteNodes(): void {
        if (this.refuseWhileLocked()) return;
        const clipboard = this.clipboardService.paste();
        if (!clipboard || !this.reactFlow || clipboard.nodes.length === 0) return;

        const { nodes: newNodes, edges: newEdges } = preparePaste({
            clipboard,
            target: this.reactFlow.screenToFlowPosition(this.lastMousePosition),
            existingNodes: this.reactFlow.getNodes(),
            nextId: () => (++this.maxNodeId).toString()
        });

        const edgesBefore = this.reactFlow.getEdges();
        const nodeIdsBefore = new Set(this.reactFlow.getNodes().map(n => n.id));
        // Deselect existing nodes and add new ones
        this.reactFlow.setNodes(nodes =>
            orderParentFirst([...nodes.map(n => ({ ...n, selected: false })), ...newNodes])
        );
        this.reactFlow.addEdges(newEdges);
        // Only a pasted connection into a node that already existed makes earlier results stale.
        const stale = targetsOfAddedEdges(newEdges, edgesBefore, nodeIdsBefore);
        if (stale.length > 0) this.workflowEditorRef.current?.resetNodes(stale);
        // Defer history recording to allow React state to update first
        setTimeout(() => this.onHistoryChange(), 0);
    }

    hasClipboardContent(): boolean {
        return !this.isEditorLocked() && this.clipboardService.hasContent();
    }

    deleteSelectedNodes(): void {
        if (this.refuseWhileLocked()) return;
        if (!this.reactFlow) return;
        this.workflowEditorRef.current?.deleteSelectedNodes();
    }

    selectAllNodes(): void {
        if (!this.reactFlow) return;
        this.reactFlow.setNodes(nodes => nodes.map(n => ({ ...n, selected: true })));
    }

    // Undo/Redo methods
    canUndo(): boolean {
        return !this.isEditorLocked() && this.historyIndex > 0;
    }

    canRedo(): boolean {
        return !this.isEditorLocked() && this.historyIndex < this.history.length - 1;
    }

    undo(): void {
        if (this.refuseWhileLocked()) return;
        if (!this.canUndo() || !this.reactFlow) return;

        this.isUndoRedoAction = true;
        this.historyIndex--;
        const prevState = this.history[this.historyIndex];

        this.reactFlow.setNodes(prevState.nodes);
        this.reactFlow.setEdges(prevState.edges);

        this.isUndoRedoAction = false;
    }

    redo(): void {
        if (this.refuseWhileLocked()) return;
        if (!this.canRedo() || !this.reactFlow) return;

        this.isUndoRedoAction = true;
        this.historyIndex++;
        const nextState = this.history[this.historyIndex];

        this.reactFlow.setNodes(nextState.nodes);
        this.reactFlow.setEdges(nextState.edges);

        this.isUndoRedoAction = false;
    }

    protected render(): ReactNode {
        return (
            <ReactFlowProvider>
                <WorkflowEditorWidgetHOC
                    workflow={this.workflow}
                    runCache={this.runCache}
                    onRunCacheChange={this.handleRunCacheChange}
                    onDefinitionsRefreshed={this.handleDefinitionsRefreshed}
                    unsupportedReason={this.unsupportedReason}
                    editorKey={this.editorKey}
                    onChange={this.onChange}
                    onContextMenu={this.handleContextMenu}
                    onHistoryChange={this.onHistoryChange}
                    onRunSuccess={this.handleRunSuccess}
                    onRunFailure={this.handleRunFailure}
                    onTopologyError={this.handleTopologyError}
                    onConfirmLoopDelete={this.handleLoopDeleteChoice}
                    onPlayRejected={this.handlePlayRejected}
                    onPlayWarnings={this.handlePlayWarnings}
                    onPlayStopError={this.handlePlayStopError}
                    onRunUnconfirmed={this.handleRunUnconfirmed}
                    setReactflow={(rFlow)=>{this.reactFlow = rFlow}}
                    workflowEditorRef={this.workflowEditorRef}/>
            </ReactFlowProvider>
        );
    }
}

interface WorkflowEditorWidgetHOCProps {
    workflow?: IWorkflow;
    runCache: PartialRunCache;
    onRunCacheChange: (cache: PartialRunCache) => void;
    onDefinitionsRefreshed: (nodes: IWorkflow['nodes']) => void;
    unsupportedReason?: string;
    editorKey: number;
    setReactflow: (reactflow: ReactFlowInstance)=>void;
    onChange: (workflow: IWorkflow)=>void;
    onContextMenu: (event: React.MouseEvent, selectedNodeId?: string)=>void;
    onHistoryChange: ()=>void;
    onRunSuccess: (workflowId: string)=>void;
    onRunFailure: (message: string)=>void;
    onTopologyError: (message: string) => void;
    onConfirmLoopDelete: (loopCount: number) => Promise<LoopDeleteChoice | undefined>;
    onPlayRejected: (message: string) => void;
    onPlayWarnings: (warnings: string[]) => void;
    onPlayStopError: (message: string) => void;
    onRunUnconfirmed: (message: string) => void;
    workflowEditorRef: React.RefObject<WorkflowEditorRef>;
}

function WorkflowEditorWidgetHOC({
        workflow,
        runCache,
        onRunCacheChange,
        onDefinitionsRefreshed,
        unsupportedReason,
        editorKey,
        setReactflow,
        onChange,
        onContextMenu,
        onHistoryChange,
        onRunSuccess,
        onRunFailure,
        onTopologyError,
        onConfirmLoopDelete,
        onPlayRejected,
        onPlayWarnings,
        onPlayStopError,
        onRunUnconfirmed,
        workflowEditorRef
    }: WorkflowEditorWidgetHOCProps
) {
    const [theme] = useMUIThemeStore((state)=>([state.theme]))
    const reactFlow = useReactFlow();
    const cssTheme = experimental_extendTheme(toCssVarsThemeOptions(theme));

    useEffect(() => {
        setReactflow(reactFlow);
    }, [reactFlow]);

    return(
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <CssVarsProvider theme={cssTheme}></CssVarsProvider>
            {!workflow && unsupportedReason && <UnsupportedWorkflowNotice reason={unsupportedReason} />}
            {workflow && <WorkflowEditorErrorBoundary key={editorKey}>
                <WorkflowEditor
                    ref={workflowEditorRef}
                    onChange={onChange}
                    workflow={workflow}
                    initialRunCache={runCache}
                    onRunCacheChange={onRunCacheChange}
                    onDefinitionsRefreshed={onDefinitionsRefreshed}
                    onContextMenu={onContextMenu}
                    onHistoryChange={onHistoryChange}
                    onRunSuccess={onRunSuccess}
                    onRunFailure={onRunFailure}
                    onTopologyError={onTopologyError}
                    onConfirmLoopDelete={onConfirmLoopDelete}
                    onPlayRejected={onPlayRejected}
                    onPlayWarnings={onPlayWarnings}
                    onPlayStopError={onPlayStopError}
                    onRunUnconfirmed={onRunUnconfirmed}/>
            </WorkflowEditorErrorBoundary>}
        </ThemeProvider>
    );
}