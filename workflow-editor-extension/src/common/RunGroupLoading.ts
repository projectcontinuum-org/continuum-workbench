/**
 * Loads the first page of every run group of one workflow. The calls to the platform are injected
 * ({@link RunGroupSource}), so the rules below are plain logic that specs exercise with fakes:
 *
 * - the groups are one per schedule that runs the workflow plus the group of runs without a schedule;
 * - a group without runs (in the selected time range) is dropped;
 * - when the schedule list cannot be loaded, the error is reported and the workflow still shows its runs without a
 *   schedule and, in one generic group, all scheduled runs, so no run is hidden - only the schedule labels are lost;
 * - when one group's query fails, the error is reported and only that group is left out.
 */
import { RunGroup, ScheduleGroupSource, runGroupsOf, unlabelledRunGroups } from './RunGroups';
import { RunsPage, hasMorePages } from './RunsPage';

/** The two reads loading needs. The run query already knows the time filter and the page size. */
export interface RunGroupSource<T> {
    /** All schedules of the owner. */
    listSchedules(): Promise<ScheduleGroupSource[]>;
    /** One page of the runs of one group of the workflow being loaded. */
    listRuns(group: RunGroup, page: number): Promise<RunsPage<T>>;
}

/** A group with runs: its first page, and whether further pages exist. */
export interface LoadedRunGroup<T> {
    group: RunGroup;
    runs: T[];
    hasMore: boolean;
}

export interface RunGroupsResult<T> {
    /** Groups that have runs, in display order. */
    groups: LoadedRunGroup<T>[];
    /** Set when the schedule list could not be loaded. */
    scheduleListError?: unknown;
    /** Groups whose first page could not be loaded. */
    groupErrors: { group: RunGroup; error: unknown }[];
}

export async function loadRunGroups<T>(source: RunGroupSource<T>, workflowPath: string): Promise<RunGroupsResult<T>> {
    let scheduleListError: unknown;
    let wanted: RunGroup[];
    try {
        wanted = runGroupsOf(await source.listSchedules(), workflowPath);
    } catch (error) {
        scheduleListError = error;
        wanted = unlabelledRunGroups();
    }

    const outcomes = await Promise.all(wanted.map(group => loadFirstPage(source, group)));

    const result: RunGroupsResult<T> = { groups: [], groupErrors: [] };
    if (scheduleListError !== undefined) {
        result.scheduleListError = scheduleListError;
    }
    for (const outcome of outcomes) {
        if ('error' in outcome) {
            result.groupErrors.push({ group: outcome.group, error: outcome.error });
        } else if (outcome.runs.length > 0) {
            result.groups.push(outcome);
        }
    }
    return result;
}

async function loadFirstPage<T>(
    source: RunGroupSource<T>,
    group: RunGroup,
): Promise<LoadedRunGroup<T> | { group: RunGroup; error: unknown }> {
    try {
        const page = await source.listRuns(group, 0);
        return { group, runs: page.content, hasMore: hasMorePages(page, 0) };
    } catch (error) {
        return { group, error };
    }
}
