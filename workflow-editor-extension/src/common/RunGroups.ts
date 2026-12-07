/**
 * The groups a workflow's runs are shown in, and the exact RSQL filter that selects each group's runs.
 *
 * Runs are grouped by the `scheduleId` the API returns on every run, never by a name the workbench encoded into the
 * workflow path. A schedule's group is labelled with the schedule's own `name`. Runs started directly, and runs whose
 * schedule was deleted (the platform clears the link on delete), have no `scheduleId` and share one group.
 */
import { rsqlComparison } from './SafeEncoding';
import { schedulesOfWorkflow } from './ScheduleOwnership';

/** Caption of the group of runs without a schedule. It also holds the runs of deleted schedules. */
export const MANUAL_RUN_GROUP_LABEL = '(manual / deleted schedules)';
/** Caption of the single group shown for scheduled runs when the schedule list could not be loaded. */
export const UNLABELLED_SCHEDULED_GROUP_LABEL = '(scheduled runs)';

export type RunGroup =
    /** Runs without a schedule: started directly, or their schedule was deleted. */
    | { kind: 'manual' }
    /** Runs of one existing schedule. */
    | { kind: 'schedule'; scheduleId: string; label: string }
    /** All runs of any schedule, shown when the schedule list is unavailable and no label can be given. */
    | { kind: 'scheduled-unlabelled' };

/** The part of a schedule a group needs. */
export interface ScheduleGroupSource {
    scheduleId: string;
    name: string;
    workflowName: string;
}

/**
 * A key that is unique among the groups of one workflow: the schedule id, so two schedules with the same label are
 * two groups. A label never serves as a key.
 */
export function runGroupKey(group: RunGroup): string {
    switch (group.kind) {
        case 'manual': return 'manual';
        case 'scheduled-unlabelled': return 'scheduled';
        case 'schedule': return group.scheduleId;
    }
}

/** The caption of a group. */
export function runGroupLabel(group: RunGroup): string {
    switch (group.kind) {
        case 'manual': return MANUAL_RUN_GROUP_LABEL;
        case 'scheduled-unlabelled': return UNLABELLED_SCHEDULED_GROUP_LABEL;
        case 'schedule': return group.label;
    }
}

/**
 * The groups of the workflow at `workflowPath`: one per schedule that runs it, sorted by label (case-insensitive, then
 * by schedule id), followed by the group of runs without a schedule.
 */
export function runGroupsOf(schedules: readonly ScheduleGroupSource[], workflowPath: string): RunGroup[] {
    const scheduleGroups: RunGroup[] = schedulesOfWorkflow(schedules, workflowPath)
        .map(schedule => ({ kind: 'schedule' as const, scheduleId: schedule.scheduleId, label: schedule.name }))
        .sort(compareScheduleGroups);
    return [...scheduleGroups, { kind: 'manual' }];
}

/** The groups shown when the schedule list is unavailable: runs without a schedule, and all scheduled runs. */
export function unlabelledRunGroups(): RunGroup[] {
    return [{ kind: 'manual' }, { kind: 'scheduled-unlabelled' }];
}

/**
 * The RSQL filter for the runs of one group of the workflow at `workflowPath`, optionally narrowed by the toolbar's
 * time fragment. Values go through `rsqlComparison`. Runs without a schedule are selected with `=isnull=true`: the
 * api-server rejects `==null` (the value has the wrong type) with a 400.
 */
export function runGroupFilter(workflowPath: string, group: RunGroup, timeFilter?: string): string {
    const parts = [rsqlComparison('workflowUri', '==', workflowPath), scheduleClause(group)];
    if (timeFilter) {
        // RSQL `,` is OR and binds weaker than `;` (AND): without the parentheses a fragment containing `,` would
        // widen the query beyond this workflow and group.
        parts.push(`(${timeFilter})`);
    }
    return parts.join(';');
}

function scheduleClause(group: RunGroup): string {
    switch (group.kind) {
        case 'manual': return 'scheduleId=isnull=true';
        case 'scheduled-unlabelled': return 'scheduleId=isnotnull=true';
        case 'schedule': return rsqlComparison('scheduleId', '==', group.scheduleId);
    }
}

function compareScheduleGroups(a: RunGroup, b: RunGroup): number {
    if (a.kind !== 'schedule' || b.kind !== 'schedule') {
        return 0;
    }
    const byLabel = a.label.toLowerCase().localeCompare(b.label.toLowerCase());
    if (byLabel !== 0) {
        return byLabel;
    }
    return a.scheduleId < b.scheduleId ? -1 : a.scheduleId > b.scheduleId ? 1 : 0;
}
