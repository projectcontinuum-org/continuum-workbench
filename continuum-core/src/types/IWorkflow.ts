import type { Edge, Node } from "reactflow";

export default interface IWorkflow {
    /** Workflow format version (inside WORKFLOW_SUPPORTED_VERSION_MIN..MAX), not an edit counter. */
    version: number;
    name: string;
    active: boolean;
    nodes: Node[];
    edges: Edge[];
    settings?: object;
};