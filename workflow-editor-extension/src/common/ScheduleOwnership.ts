/**
 * Which schedules belong to a workflow. A schedule runs the workflow named by its stored snapshot
 * (`continuumWorkflowModel.name`, exposed as `workflowName`), which is the workflow's real path. The Schedule dialog,
 * "Pause/Resume all schedules" and the Runs tree all use this one rule, so they cannot disagree.
 *
 * This is plain equality on an API field. The schedule's own `name` is a free label and is never consulted.
 */

/** The part of a schedule the ownership rule needs. */
export interface ScheduleWorkflowRef {
    workflowName: string;
}

/** True when the schedule runs the workflow at `workflowPath`. */
export function isScheduleOfWorkflow(schedule: ScheduleWorkflowRef, workflowPath: string): boolean {
    return schedule.workflowName === workflowPath;
}

/** The schedules that run the workflow at `workflowPath`, in their original order. */
export function schedulesOfWorkflow<T extends ScheduleWorkflowRef>(schedules: readonly T[], workflowPath: string): T[] {
    return schedules.filter(schedule => isScheduleOfWorkflow(schedule, workflowPath));
}
