import * as React from 'react';
import type { FlowVariablesResponse } from '../../../generated/api-server';
import { buildFlowVariablesQuery, flowVariablesQueryKey } from '../../../common/FlowVariablePresentation';
import { flowVariablesService } from '../../service/FlowVariablesService';

const DEBOUNCE_MS = 300;

export type FlowVariablesState =
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'ready'; response: FlowVariablesResponse }
    | { status: 'error'; message: string };

/**
 * The server's answer to "which flow variables can this node read", for the workflow, target and stored outputs given.
 * Asks again (debounced) only when the graph shape, the target or the stored variables change. `idle` while there is
 * no workflow or target to ask about.
 */
export function useFlowVariables(
    workflow: Parameters<typeof buildFlowVariablesQuery>[0] | undefined,
    targetNodeId: string | undefined,
    nodeToOutputsMap: Parameters<typeof buildFlowVariablesQuery>[2],
): FlowVariablesState {
    const query = React.useMemo(
        () => (workflow && targetNodeId ? buildFlowVariablesQuery(workflow, targetNodeId, nodeToOutputsMap) : undefined),
        [workflow, targetNodeId, nodeToOutputsMap]);
    const key = query ? flowVariablesQueryKey(query) : undefined;
    const queryRef = React.useRef(query);
    queryRef.current = query;
    const [state, setState] = React.useState<FlowVariablesState>({ status: key ? 'loading' : 'idle' });

    React.useEffect(() => {
        const current = queryRef.current;
        if (!current) {
            setState({ status: 'idle' });
            return undefined;
        }
        let stale = false;
        setState({ status: 'loading' });
        const timer = setTimeout(() => {
            flowVariablesService.get(current).then(
                (response) => { if (!stale) setState({ status: 'ready', response }); },
                (error: unknown) => { if (!stale) setState({ status: 'error', message: error instanceof Error ? error.message : String(error) }); },
            );
        }, DEBOUNCE_MS);
        return () => { stale = true; clearTimeout(timer); };
    }, [key]);

    return state;
}
