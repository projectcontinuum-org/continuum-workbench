import React from 'react';

/** What a canvas node needs to offer its run controls. Absent outside the editor, so the run viewer shows none. */
export interface NodeRunContextValue {
    isLocked: boolean;
    play: (nodeId: string) => void;
    hasOutputs: (nodeId: string) => boolean;
    openOutputs: (nodeId: string) => void;
    canReset: (nodeId: string) => boolean;
    reset: (nodeId: string) => void;
    /** Whether every input port of the node has an incoming edge; Play is offered only then. */
    inputsConnected: (nodeId: string) => boolean;
}

const NodeRunContext = React.createContext<NodeRunContextValue | undefined>(undefined);

export function NodeRunProvider({ value, children }: React.PropsWithChildren<{ value: NodeRunContextValue }>) {
    return <NodeRunContext.Provider value={value}>{children}</NodeRunContext.Provider>;
}

export function useNodeRun(): NodeRunContextValue | undefined {
    return React.useContext(NodeRunContext);
}
