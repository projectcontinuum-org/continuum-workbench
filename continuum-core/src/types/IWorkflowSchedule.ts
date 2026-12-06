export interface IWorkflowSchedule {
    scheduleId: string;
    /** The schedule's own label, chosen by the author. It says nothing about the workflow. */
    name: string;
    /** The path of the workflow this schedule runs (the `name` of the stored workflow snapshot). */
    workflowName: string;
    ownedBy: string;
    cronExpression: string;
    timeZone?: string;
    paused: boolean;
    nextRunTimes: string[];
    createdAt: string;
    updatedAt: string;
}
