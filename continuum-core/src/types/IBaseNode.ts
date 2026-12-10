import { MimeTypes } from "../model/MimeTypes";
import type { JsonSchema } from '@jsonforms/core';

/** Mirrors `ContinuumWorkflowModel.NodeStatus` in continuum-platform-core; keep both in sync. */
export enum NodeStatus {
    ACTIVE = "ACTIVE",
    CONFIGURED = "CONFIGURED",
    SCHEDULED = "SCHEDULED",
    BUSY = "BUSY",
    SUCCESS = "SUCCESS",
    FAILED = "FAILED",
    CANCELLED = "CANCELLED",
    WARNING = "WARNING",
    PRE_PROCESSING = "PRE_PROCESSING",
    POST_PROCESSING = "POST_PROCESSING",
    SKIPPED = "SKIPPED",
    NOT_REQUESTED = "NOT_REQUESTED"
}

export interface IBaseNodeData {
    id: string;
    description: string;
    title: string;
    icon?: string;
    subTitle?: string;
    inputs?: IPorts;
    outputs?: IPorts;
    properties?: {[key: string]: any};
    propertiesSchema?: JsonSchema;
    propertiesUISchema?: any;
    credentials?: {[key: string]: any};
    nodeModel: string;
    status?: NodeStatus;
    nodeProgress?: INodeProgress;
    /** Loop runtime state: the current or most recently entered iteration; zero if none began. */
    iterationCount?: number;
    /** Loop runtime state: the effective maximum after validation, distinct from the configured property. */
    maxIterations?: number;
    retryOptions?: IRetryOptions;
    /** Editor state: whether the editor shows this loop collapsed (members hidden). Loop nodes only. */
    collapsed?: boolean | null;
    /** Id of the innermost loop this node is inside. Top-level nodes have no parent node id. */
    parentId?: string | null;
}

export interface IRetryOptions {
    initialIntervalSeconds?: number;
    backoffCoefficient?: number;
    maximumIntervalSeconds?: number;
    maximumAttempts?: number;
    doNotRetry?: string[];
}

export interface INodeProgress {
  progressPercentage: number;
  message?: string;
  stageStatus?: {[key: string]: StageStatus};
  stageDurationMs?: number;
  totalDurationMs?: number;
}

export enum StageStatus {
    PENDING = "PENDING",
    IN_PROGRESS = "IN_PROGRESS",
    COMPLETED = "COMPLETED",
    FAILED = "FAILED",
    SKIPPED = "SKIPPED"
}

export interface IPortProps {
    name:string;
    contentType: MimeTypes;
}

export interface IPorts {
    [key: string]: IPortProps
}

export interface IData {
    status: "SUCCESS" | "FAILED" | "WARNING"
    contentType: MimeTypes,
    data: any
}

export interface INodeOutputs {
    [id: string]: IData
}
