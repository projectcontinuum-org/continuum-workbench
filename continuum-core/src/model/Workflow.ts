import IWorkflow from "../types/IWorkflow";
import type { Edge, Node } from "reactflow";

export default class Workflow implements IWorkflow{
    version: number;
    name: string;
    active: boolean;
    nodes: Node[];
    edges: Edge[];
    settings?: object | undefined;

    constructor(obj: any) {
        this.version = obj.version;
        this.name = obj.name;
        this.active = obj.active;
        this.nodes = obj.nodes;
        this.edges = obj.edges;
        this.settings = obj.settings;
    }
}