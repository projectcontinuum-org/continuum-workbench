import type { IWorkflow } from "@continuum/core";
import type {
    Clock,
    RunController,
    RunReader,
    RunRecord,
    RunStarter,
    RunWatcher,
    RunWatchHandle,
} from "../../common/PartialRunSession";
import type ExecutionService from "./ExecutionService";
import type WorkflowRunsService from "./WorkflowRunsService";
import type WorkflowService from "./WorkflowService";

/**
 * Binds the real services to the small interfaces the partial-run session works against. Each adapter only forwards
 * and reshapes; no decisions live here.
 */

export function createRunStarter(workflows: WorkflowService): RunStarter<IWorkflow> {
    return {
        startPartial: (request) => workflows.startPartialWorkflow({
            workflow: request.workflow,
            targetNodeId: request.targetNodeId,
            nodeToOutputsMap: request.nodeToOutputsMap as never,
        }),
    };
}

export function createRunWatcher(execution: ExecutionService): RunWatcher {
    return {
        watch: (runId) => execution.watch(runId) as unknown as RunWatchHandle,
    };
}

export function createRunReader(runs: WorkflowRunsService): RunReader {
    return {
        readRun: async (runId): Promise<RunRecord> => {
            const run = await runs.getRunById(runId);
            return {
                status: run.status,
                workflowSnapshot: run.data?.workflowSnapshot,
                nodeToOutputMap: run.data?.nodeToOutputMap,
            };
        },
    };
}

export function createRunController(workflows: WorkflowService): RunController {
    return {
        cancel: (runId, reason) => workflows.cancelWorkflow(runId, reason),
        terminate: (runId, reason) => workflows.terminateWorkflow(runId, reason),
    };
}

export const browserClock: Clock = {
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    schedule: (callback, ms) => {
        const timer = setTimeout(callback, ms);
        return () => clearTimeout(timer);
    },
};
