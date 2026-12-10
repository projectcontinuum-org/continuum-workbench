import React from 'react';
import { IWorkflow } from '@continuum/core';
import ExecutionService from '../../service/ExecutionService';
import WorkflowRunsService from '../../service/WorkflowRunsService';
import WorkflowService from '../../service/WorkflowService';
import {
    browserClock,
    createRunController,
    createRunReader,
    createRunStarter,
    createRunWatcher,
} from '../../service/PartialRunPorts';
import { isTerminalStatus } from '../../../common/AwaitFinalStatus';
import { PartialRunSession } from '../../../common/PartialRunSession';
import { EditorRunEvent, EditorRunState, idleRunState, isRunLocked, reduceRunState } from '../../../common/EditorRunState';
import { emptyCache, evict, PartialRunCache, record } from '../../../common/PartialRunCache';
import { FingerprintGraph, graphFingerprint } from '../../../common/NodeFingerprint';
import { executionImpact, resetScopeOfAll } from '../../../common/PartialRunScope';
import { decidePlay } from '../../../common/PlayDecision';
import type { Preparation } from '../../../common/RunPreparation';
import { runExclusive, StartGuard } from '../../../common/StartGuard';
import { pickRunData } from '../../../common/NodeRunData';
import { mergeRunDisplay } from '../../../common/MergedRunDisplay';
import { canReset, nodeHasOutputs, previewSource } from '../../../common/NodePlayPresentation';
import { playRejectedMessage, startFailureReason, UNCONFIRMED_RUN_MESSAGE } from '../../../common/PartialRunMessages';
import { isLookupCancelled } from '../../../common/NodeDefinitionRefresh';

/** What a start is prepared from: the editor's graph at one moment and the node types that are not registered. */
export type EditorPreparation = Preparation<IWorkflow['nodes'][number], IWorkflow['edges'][number]>;

export interface EditorRunOptions {
    nodes: IWorkflow['nodes'];
    edges: IWorkflow['edges'];
    workflowMeta: Pick<IWorkflow, 'version' | 'name'>;
    /**
     * Shared with the Run button: while a start is being prepared no other Run or Play may start, so one click cannot
     * become two runs.
     */
    startGuard: StartGuard;
    onPlayRejected?: (message: string) => void;
    onPlayWarnings?: (warnings: string[]) => void;
    onPlayStopError?: (message: string) => void;
    onRunUnconfirmed?: (message: string) => void;
    /** Results to start with (restored from the saved file); read once. */
    initialCache?: PartialRunCache;
    /** Called with the whole cache whenever a settled run or a Reset changed it. */
    onCacheChange?: (cache: PartialRunCache) => void;
    /** Called with the nodes a Reset cleared, so the owner can remove the run state of those nodes and their edges from the workflow it holds. */
    onScopeReset?: (nodeIds: ReadonlySet<string>) => void;
    /**
     * Called before a Play starts: resolves to the graph to run (definitions refreshed, nodes and edges from the same
     * moment) and the node types the registry does not know, or to an error that stops the Play before anything is sent.
     * Without it the Play starts from the nodes and edges the hook was last given.
     */
    prepareRun?: () => Promise<EditorPreparation>;
}

function nodeStatusesOf(state: EditorRunState): Record<string, string | undefined> {
    if (state.kind !== 'ended') return {};
    return Object.fromEntries((state.snapshot?.nodes ?? []).map((node) => [node.id, node.data?.status as string | undefined]));
}

function nodeRunDataOf(state: EditorRunState): Record<string, Record<string, unknown>> {
    if (state.kind !== 'ended') return {};
    return Object.fromEntries((state.snapshot?.nodes ?? []).map((node) => [node.id, pickRunData(node.data)]));
}

/**
 * Owns the editor's partial run: the run state (which locks the editor), the in-session result cache and the
 * session that follows one run. The cache starts from the saved file and is reported on every change so the owner can
 * save it with the workflow; leaving the editor stops following a run but never
 * cancels it.
 */
export function useEditorRun(options: EditorRunOptions) {
    const [runState, setRunState] = React.useState<EditorRunState>(idleRunState);
    const stateRef = React.useRef(runState);
    const cacheRef = React.useRef<PartialRunCache>(options.initialCache ?? emptyCache);
    const startGraphRef = React.useRef<FingerprintGraph>({ nodes: [], edges: [] });
    const reusedRef = React.useRef<ReadonlySet<string>>(new Set());
    const [cacheVersion, setCacheVersion] = React.useState(0);
    const recordedRunRef = React.useRef<string | undefined>(undefined);
    const sessionRef = React.useRef<PartialRunSession<IWorkflow> | undefined>(undefined);
    const optionsRef = React.useRef(options);
    optionsRef.current = options;
    const [outputsNodeId, setOutputsNodeId] = React.useState<string | null>(null);

    /**
     * A run that has ended is settled into the cache in the same transition that ends it, so the canvas never renders
     * the ended run next to the cache as it was before. The run is settled once, with the graph it was started from.
     * An unlocked run has no confirmed final status: nothing of it is stored, and what it may have re-run (and
     * everything below) is dropped, because its old results can no longer be trusted.
     */
    const settleEndedRun = React.useCallback((state: EditorRunState) => {
        if (state.kind !== 'ended' || recordedRunRef.current === state.runId) return;
        recordedRunRef.current = state.runId;
        const graph = startGraphRef.current;
        if (isTerminalStatus(state.status)) {
            cacheRef.current = record(cacheRef.current, {
                graph,
                targetNodeId: state.targetNodeId,
                nodeStatuses: nodeStatusesOf(state),
                nodeToOutputsMap: state.outputs as never,
                nodeRunData: nodeRunDataOf(state),
                reusedNodeIds: reusedRef.current,
                runId: state.runId,
            });
        } else {
            const impact = executionImpact(state.targetNodeId, reusedRef.current, graph);
            cacheRef.current = evict(cacheRef.current, [...impact.executing, ...impact.downstream]);
        }
        setCacheVersion((version) => version + 1);
        optionsRef.current.onCacheChange?.(cacheRef.current);
    }, []);

    const dispatch = React.useCallback((event: EditorRunEvent) => {
        stateRef.current = reduceRunState(stateRef.current, event);
        settleEndedRun(stateRef.current);
        setRunState(stateRef.current);
        if (event.type === 'start-failed') {
            optionsRef.current.onPlayRejected?.(playRejectedMessage(event.message));
        } else if (event.type === 'unconfirmed') {
            optionsRef.current.onRunUnconfirmed?.(UNCONFIRMED_RUN_MESSAGE);
        }
    }, [settleEndedRun]);

    React.useEffect(() => () => sessionRef.current?.dispose(), []);

    /**
     * Prepares and starts a Play. Runs under the start guard, so nothing else starts meanwhile and the guard is handed
     * back however this ends (a refused preparation, a refused decision, a failed start).
     */
    const startPlay = React.useCallback(async (targetNodeId: string) => {
        const prepare = optionsRef.current.prepareRun;
        // Without a preparation step the graph is the one the editor holds right now.
        const preparation: EditorPreparation = prepare
            ? await prepare()
            : { nodes: optionsRef.current.nodes, edges: optionsRef.current.edges, unregistered: [], definitionsChanged: false };
        // A run may have taken the editor while the definitions were loading.
        if (isRunLocked(stateRef.current)) return;
        const decision = decidePlay(preparation, cacheRef.current, targetNodeId);
        if (decision.kind === 'rejected') {
            optionsRef.current.onPlayRejected?.(decision.message);
            return;
        }
        const { graph, nodeToOutputsMap } = decision;
        reusedRef.current = new Set(Object.keys(nodeToOutputsMap));
        startGraphRef.current = graph;
        dispatch({ type: 'start-requested', targetNodeId, graphFingerprint: graphFingerprint(graph) });
        sessionRef.current?.dispose();
        const session = new PartialRunSession<IWorkflow>({
            starter: createRunStarter(new WorkflowService()),
            watcher: createRunWatcher(new ExecutionService()),
            reader: createRunReader(new WorkflowRunsService()),
            controller: createRunController(new WorkflowService()),
            clock: browserClock,
            onEvent: dispatch,
        });
        sessionRef.current = session;
        const { version, name } = optionsRef.current.workflowMeta;
        const started = await session.start({
            workflow: { version, name, active: true, nodes: graph.nodes, edges: graph.edges } as IWorkflow,
            targetNodeId,
            nodeToOutputsMap,
        });
        if (started?.warnings.length) optionsRef.current.onPlayWarnings?.(started.warnings);
    }, [dispatch]);

    const playNode = React.useCallback(async (targetNodeId: string) => {
        if (isRunLocked(stateRef.current)) return;
        await runExclusive(optionsRef.current.startGuard, async () => {
            try {
                await startPlay(targetNodeId);
            } catch (error) {
                // The editor was closed while the definitions were loading: nothing started and nobody is left to tell.
                if (isLookupCancelled(error)) return;
                // Refusals and failed starts are reported where they happen; this is for something unexpected breaking
                // in between. Nothing started (a run that is already under way is not a failed start), so hand the
                // editor back if it was waiting for one and tell the user why.
                console.error(error);
                if (stateRef.current.kind !== 'running') {
                    dispatch({ type: 'start-failed', message: startFailureReason(error) });
                }
            }
        });
    }, [startPlay, dispatch]);

    const askSession = React.useCallback(async (action: 'stop' | 'terminate') => {
        try {
            if (action === 'stop') dispatch({ type: 'stop-requested' });
            await (action === 'stop' ? sessionRef.current?.stop() : sessionRef.current?.terminate());
        } catch (error) {
            // The request did not reach the platform: Stop must be offered again.
            if (action === 'stop') dispatch({ type: 'stop-failed' });
            optionsRef.current.onPlayStopError?.(error instanceof Error ? error.message : String(error));
        }
    }, [dispatch]);

    const unlock = React.useCallback(() => {
        sessionRef.current?.dispose();
        dispatch({ type: 'unlock' });
    }, [dispatch]);

    /** Resets every given node together with everything downstream of it (a loop as one unit). */
    const resetNodes = React.useCallback((nodeIds: ReadonlyArray<string>) => {
        if (isRunLocked(stateRef.current) || nodeIds.length === 0) return;
        const scope = resetScopeOfAll(nodeIds, { nodes: optionsRef.current.nodes, edges: optionsRef.current.edges });
        cacheRef.current = evict(cacheRef.current, scope);
        optionsRef.current.onScopeReset?.(scope);
        setCacheVersion((version) => version + 1);
        optionsRef.current.onCacheChange?.(cacheRef.current);
        const edgeIds = optionsRef.current.edges.filter((edge) => scope.has(edge.source) && edge.id !== undefined).map((edge) => edge.id as string);
        dispatch({ type: 'reset', nodeIds: [...scope], edgeIds });
    }, [dispatch]);
    const resetNode = React.useCallback((nodeId: string) => resetNodes([nodeId]), [resetNodes]);

    // What the canvas shows: the last run's statuses merged with every node whose result the cache still holds.
    const display = React.useMemo(
        () => mergeRunDisplay(runState, cacheRef.current, { nodes: options.nodes, edges: options.edges }, reusedRef.current),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [runState, cacheVersion, options.nodes, options.edges]);
    const displayRef = React.useRef(display);
    displayRef.current = display;
    const preview = React.useMemo(() => previewSource(display.state, display.outputRunIds), [display]);

    return {
        runState,
        displayState: display.state,
        isRunLocked: isRunLocked(runState),
        playNode,
        stop: React.useCallback(() => askSession('stop'), [askSession]),
        terminate: React.useCallback(() => askSession('terminate'), [askSession]),
        resetNode,
        resetNodes,
        unlock,
        canReset: React.useCallback((nodeId: string) => canReset(nodeId, display.state), [display]),
        hasOutputs: React.useCallback((nodeId: string) => nodeHasOutputs(nodeId, display.state), [display]),
        outputsPreview: preview,
        outputsNodeId,
        openOutputs: React.useCallback((nodeId: string) => {
            if (nodeHasOutputs(nodeId, displayRef.current.state)) setOutputsNodeId(nodeId);
        }, []),
        closeOutputs: React.useCallback(() => setOutputsNodeId(null), []),
    };
}
