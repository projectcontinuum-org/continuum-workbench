import React from 'react';

/** Looks up the offline-icon text of a canvas node by its id; undefined when the node is live. */
export type NodeAvailabilityLookup = (nodeId: string) => string | undefined;

const NodeAvailabilityContext = React.createContext<NodeAvailabilityLookup | undefined>(undefined);

export function NodeAvailabilityProvider({ value, children }: React.PropsWithChildren<{ value: NodeAvailabilityLookup }>) {
    return <NodeAvailabilityContext.Provider value={value}>{children}</NodeAvailabilityContext.Provider>;
}

export function useNodeAvailabilityLabel(nodeId: string): string | undefined {
    return React.useContext(NodeAvailabilityContext)?.(nodeId);
}
