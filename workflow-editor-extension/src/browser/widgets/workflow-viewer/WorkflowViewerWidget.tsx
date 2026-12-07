import React, { ReactNode, useEffect } from "react";
import { Message, ReactWidget } from "@theia/core/lib/browser";
import { ConfirmDialog } from "@theia/core/lib/browser/dialogs";
import { MessageService, URI } from "@theia/core";
import { IExecution, IJobUpdate, INodeToOutputsMap, IWorkflow } from "@continuum/core";
import { CssBaseline, Experimental_CssVarsProvider as CssVarsProvider, experimental_extendTheme, ThemeProvider } from "@mui/material";
import WorkflowViewer from "../../components/workflow-viewer/WorkflowViewer";
import { ReactFlowInstance, ReactFlowProvider, useReactFlow } from "reactflow";
import { useMUIThemeStore } from "../../store/MUIThemeStore";
import { toCssVarsThemeOptions } from "../../theme/CssVarsThemeOptions";
import ExecutionService, { IExecutionMessage, WatchEventHandler } from "../../service/ExecutionService";
import WorkflowService from "../../service/WorkflowService";
import { Disposable } from "@theia/core/shared/vscode-languageserver-protocol";
import WorkflowRunsService from "../../service/WorkflowRunsService";
import { awaitFinalStatus, isReadbackSettled, ReadbackContext, readbackOutcome } from "../../../common/AwaitFinalStatus";
import { failureToastText } from "../../../common/FailureToast";

/** After a terminate request: how often, and for how long, the run record is read for a final status. */
const TERMINATE_READBACK_INTERVAL_MS = 2000;
const TERMINATE_READBACK_TIMEOUT_MS = 30000;

export const WorkflowViewerWidgetOptions = Symbol('WorkflowViewerWidgetOptions');
export interface WorkflowViewerWidgetOptions {
    uri: URI,
    execution: IExecution
}

export default class WorkflowViewerWidget extends ReactWidget {
    static readonly ID = 'continuum-workflow-viewer:widget';
    protected workflow?: IWorkflow;
    protected executionStatus?: IJobUpdate["status"];
    protected nodeToOutputsMap: INodeToOutputsMap;
    protected historyEventCount?: number;
    protected historyEventLimit?: number;
    protected reactFlow: ReactFlowInstance;
    protected ws?: WatchEventHandler;
    protected executionService = new ExecutionService();
    protected workflowService = new WorkflowService();
    protected mounted: boolean = false;
    /** Identifies the newest read-back of the run record; a read-back that replaces another one takes the next value. */
    protected readbackToken = 0;

    constructor(
        private readonly options: WorkflowViewerWidgetOptions,
        private readonly messageService: MessageService
    ) {
        super();
        this.title.closable = true;
        this.workflow = this.options.execution.workflow_snapshot;
        this.executionStatus = this.options.execution.status as IJobUpdate["status"];
        this.nodeToOutputsMap = this.options.execution.nodeToOutputsMap;
    }

    async initLabel(): Promise<void> {
        this.id = `${WorkflowViewerWidget.ID}:${this.options.uri}`;

        // If the execution was opened from the Workflow Runs tree, it only has
        // summary data (no workflow_snapshot/nodeToOutputsMap). Fetch the full
        // entity from the API to get the `data` column.
        if (!this.options.execution.workflow_snapshot) {
            try {
                const executionId = this.options.execution.id || this.options.execution.workflowId;
                const workflowRunsService = new WorkflowRunsService();
                const fullRun = await workflowRunsService.getRunById(executionId);
                this.workflow = fullRun.data?.workflowSnapshot;
                this.executionStatus = fullRun.status as IJobUpdate["status"];
                this.nodeToOutputsMap = fullRun.data?.nodeToOutputMap || {};
                this.title.label = new Date(fullRun.createdAt).toLocaleString();
                this.title.caption = this.workflow?.name || executionId;
            } catch (error) {
                console.error('[WorkflowViewerWidget] Failed to fetch full workflow run:', error);
            }
        } else {
            this.title.label = new Date(this.options.execution.createdAtTimestampUtc).toLocaleString();
            this.title.caption = `${this.options.execution.workflow_snapshot?.name}`;
        }

        this.title.iconClass = 'fa fa-eye';
        this.ws = this.executionService.watch(this.options.execution.id);
        this.mounted = true;
        this.ws.onmessage = (event: IExecutionMessage) => {
            this.workflow = event.data.workflow;
            this.executionStatus = event.data.status;
            this.nodeToOutputsMap = event.data.nodeToOutputsMap;
            this.historyEventCount = event.data.historyEventCount ?? this.historyEventCount;
            this.historyEventLimit = event.data.historyEventLimit ?? this.historyEventLimit;
            if (this.mounted) {
                try {
                    this.update();
                } catch(e) {
                    // this.ws?.close();
                }
            }
        };
        this.ws.onclose = () => {
            console.log(`ws closed ${this.options.execution.id}`);
        };
        this.toDispose.push(Disposable.create(()=>{
            if (this.ws) {
                this.ws.close();
            }
            this.mounted = false;
        }));
        this.update();
    }

    protected onAfterAttach(msg: Message): void {
        console.log(`onAfterAttach WorkflowViewerWidget ${this.options.execution.id}`);
        this.initLabel();
        super.onAfterAttach(msg);
    }

    protected handleCancelRequest = async (): Promise<void> => {
        const confirmed = await new ConfirmDialog({
            title: 'Cancel Workflow',
            msg: 'This will request a graceful cancellation of the running workflow. Continue?'
        }).open();
        if (!confirmed) {
            return;
        }
        // Cancel starts no read-back and must not end one that is already running for a terminate.
        try {
            await this.workflowService.cancelWorkflow(this.options.execution.workflowId);
            this.messageService.info('Cancellation requested.');
        } catch (error) {
            this.messageService.error(failureToastText('cancel workflow', error));
        }
    }

    protected handleTerminateRequest = async (): Promise<void> => {
        const confirmed = await new ConfirmDialog({
            title: 'Terminate Workflow',
            msg: 'This will immediately kill the workflow with no cleanup. This cannot be undone. Continue?'
        }).open();
        if (!confirmed) {
            return;
        }
        try {
            await this.workflowService.terminateWorkflow(this.options.execution.workflowId);
            this.messageService.info('Termination requested.');
        } catch (error) {
            this.messageService.error(failureToastText('terminate workflow', error));
            return;
        }
        // The platform only accepted the request: the run normally publishes its final status as a live update (handled
        // in `ws.onmessage`), and a run that publishes nothing is terminated and recorded by the platform a few seconds
        // later. The status is therefore never assumed here; it is read back from the run record as a fallback.
        // The token is taken only now: a terminate request the platform refused must not end an earlier read-back, and
        // only a read-back that replaces another one invalidates it.
        await this.showRecordedStatus(++this.readbackToken);
    }

    /** Fallback for a run that sends no final live update: shows the final status the platform recorded for it. */
    private async showRecordedStatus(token: number): Promise<void> {
        const workflowId = this.options.execution.workflowId;
        const runs = new WorkflowRunsService();
        const context = (): ReadbackContext => ({
            token, currentToken: this.readbackToken, mounted: this.mounted, liveStatus: this.executionStatus,
        });
        try {
            const status = await awaitFinalStatus({
                readStatus: async () => (await runs.getRunById(workflowId)).status,
                intervalMs: TERMINATE_READBACK_INTERVAL_MS,
                timeoutMs: TERMINATE_READBACK_TIMEOUT_MS,
                sleep: ms => new Promise<void>(resolve => setTimeout(resolve, ms)),
                shouldStop: () => isReadbackSettled(context()),
                onError: error => console.error('[WorkflowViewerWidget] Failed to read the run status after terminate:', error),
            });
            const outcome = readbackOutcome(context(), status);
            if (outcome === 'apply') {
                this.executionStatus = status as IJobUpdate["status"];
                this.update();
            } else if (outcome === 'unreported') {
                console.error('[WorkflowViewerWidget] No final status was read after terminate; last status read:', status);
                this.messageService.warn('The platform has not reported the final status yet; reopen the run to refresh it.');
            }
        } catch (error) {
            console.error('[WorkflowViewerWidget] Failed to show the run status after terminate:', error);
        }
    }

    protected render(): ReactNode {
        return (
            <ReactFlowProvider>
                <WorkflowViewerWidgetHOC
                    workflowId={this.options.execution.workflowId}
                    workflow={this.workflow}
                    executionStatus={this.executionStatus}
                    nodeToOutputsMap={this.nodeToOutputsMap}
                    historyEventCount={this.historyEventCount}
                    historyEventLimit={this.historyEventLimit}
                    setReactflow={(rFlow)=>{this.reactFlow = rFlow}}
                    onCancelRequest={this.handleCancelRequest}
                    onTerminateRequest={this.handleTerminateRequest}/>
            </ReactFlowProvider>
        );
    }
}

interface WorkflowViewerWidgetHOCProps {
    /** Workflow id of the run being viewed. */
    workflowId: string;
    workflow?: IWorkflow;
    setReactflow: (reactflow: ReactFlowInstance)=>void;
    executionStatus?: IJobUpdate["status"];
    nodeToOutputsMap: INodeToOutputsMap;
    historyEventCount?: number;
    historyEventLimit?: number;
    onCancelRequest: () => void;
    onTerminateRequest: () => void;
}

function WorkflowViewerWidgetHOC({
    workflowId,
    workflow,
    setReactflow,
    executionStatus,
    nodeToOutputsMap,
    historyEventCount,
    historyEventLimit,
    onCancelRequest,
    onTerminateRequest
}: WorkflowViewerWidgetHOCProps) {

    const [theme] = useMUIThemeStore((state)=>([state.theme]))
    const reactFlow = useReactFlow();
    const cssTheme = experimental_extendTheme(toCssVarsThemeOptions(theme));

    useEffect(() => {
        setReactflow(reactFlow);
    }, [reactFlow, setReactflow]);

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <CssVarsProvider theme={cssTheme}></CssVarsProvider>
            {workflow && <WorkflowViewer
                workflowId={workflowId}
                workflowSnapshot={workflow}
                executionStatus={executionStatus}
                nodeToOutputsMap={nodeToOutputsMap}
                historyEventCount={historyEventCount}
                historyEventLimit={historyEventLimit}
                onCancelRequest={onCancelRequest}
                onTerminateRequest={onTerminateRequest}/>}
        </ThemeProvider>
    );
}