/**
 * Builds the request that creates a schedule. The schedule's `name` is its label; the stored workflow snapshot is
 * named with the workflow's real path, because the platform records that name as the `workflowUri` of every run the
 * schedule starts. Nothing is encoded into either string, so nothing has to be parsed back out of them later.
 */
import type { ICreateWorkflowScheduleRequest } from '@continuum/core';
import { sanitizeScheduleLabel } from './ScheduleLabel';

export interface CreateScheduleRequestInput {
    /** The path of the workflow being scheduled. */
    workflowPath: string;
    /** The label the author typed; sanitized here. */
    label: string;
    /** Format version of the workflow snapshot. */
    workflowVersion: number;
    cronExpression: string;
    /** IANA time zone; absent means UTC. */
    timeZone?: string | null;
    nodes: ICreateWorkflowScheduleRequest['continuumWorkflowModel']['nodes'];
    edges: ICreateWorkflowScheduleRequest['continuumWorkflowModel']['edges'];
}

export function buildCreateScheduleRequest(input: CreateScheduleRequestInput): ICreateWorkflowScheduleRequest {
    return {
        name: sanitizeScheduleLabel(input.label),
        cronExpression: input.cronExpression.trim(),
        timeZone: input.timeZone ?? undefined,
        continuumWorkflowModel: {
            version: input.workflowVersion,
            name: input.workflowPath,
            active: false,
            edges: input.edges,
            nodes: input.nodes,
        },
    };
}
