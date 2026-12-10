import React from 'react';
import NodeExplorerService from '../../service/NodeExplorerService';
import {
    applyCheckOutcome,
    AvailabilityCheckState,
    buildAvailabilityWarning,
    collectNodeModels,
    INITIAL_CHECK_STATE,
    nodeModelsKey,
    planCheck,
    resetCheckState,
    UnavailableNodeEntry,
} from '../../../common/NodeAvailabilityWarning';
import type { NodeLike } from '../../../common/NodeDefinitionMerge';

const DEBOUNCE_MS = 400;

/**
 * Keeps the list of workflow nodes that are expired or not registered. Checks when the editor opens and whenever the
 * set of node types changes (debounced), and on demand via `checkNow` (before a run, or the banner refresh). `checking` is true while a
 * call is in flight; a failed check keeps the previous result, is logged and sets `checkFailed` until the next success. Identical requests share one in-flight call and an answer
 * that is no longer the latest question is dropped.
 */
export function useNodeAvailabilityWarning(nodes: ReadonlyArray<NodeLike>): {
    entries: UnavailableNodeEntry[];
    checkNow: () => void;
    checking: boolean;
    checkFailed: boolean;
} {
    const service = React.useMemo(() => new NodeExplorerService(), []);
    const [state, setState] = React.useState<AvailabilityCheckState>(INITIAL_CHECK_STATE);
    const [checking, setChecking] = React.useState(false);
    const nodesRef = React.useRef(nodes);
    nodesRef.current = nodes;
    const latest = React.useRef(0);
    const inFlight = React.useRef<string | undefined>(undefined);
    const mounted = React.useRef(true);
    React.useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    const check = React.useCallback(async () => {
        const models = collectNodeModels(nodesRef.current);
        const plan = planCheck(models, inFlight.current);
        if (plan.action === 'reset') {
            latest.current += 1;
            inFlight.current = undefined;
            setChecking(false);
            setState(resetCheckState);
            return;
        }
        if (plan.action === 'skip') {
            return;
        }
        const key = plan.key;
        inFlight.current = key;
        setChecking(true);
        const ticket = ++latest.current;
        try {
            const items = await service.getNodeAvailability(models);
            if (mounted.current) {
                const entries = buildAvailabilityWarning(nodesRef.current, items);
                setState((previous) => applyCheckOutcome(previous, { ok: true, entries }, ticket === latest.current));
            }
        } catch (error) {
            console.error('Unable to check node availability', error);
            if (mounted.current) {
                setState((previous) => applyCheckOutcome(previous, { ok: false }, ticket === latest.current));
            }
        } finally {
            if (inFlight.current === key && ticket === latest.current) {
                inFlight.current = undefined;
            }
            if (mounted.current && ticket === latest.current) {
                setChecking(false);
            }
        }
    }, [service]);

    const key = nodeModelsKey(collectNodeModels(nodes));
    React.useEffect(() => {
        const timer = setTimeout(() => { void check(); }, DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [key, check]);

    const checkNow = React.useCallback(() => { void check(); }, [check]);
    return { entries: state.entries, checkNow, checking, checkFailed: state.failed };
}
