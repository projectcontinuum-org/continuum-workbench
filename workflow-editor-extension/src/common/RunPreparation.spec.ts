import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { refreshNodeDefinitions } from './NodeDefinitionRefresh';
import { completePreparation, EditorGraph, isRefused, Preparation, PreparedRun, WORKFLOW_CHANGED_WHILE_PREPARING_MESSAGE } from './RunPreparation';

const registered = { nodeModel: 'm.A', title: 'Registry title', description: 'fresh', outputs: { out: { name: 'out' } } };
const node = (id: string, nodeModel: string, extra: Record<string, unknown> = {}) => ({
    id, position: { x: 0, y: 0 }, data: { nodeModel, title: id, description: 'stale', properties: {}, ...extra },
});
const edge = (id: string, source: string, target: string) => ({ id, source, target });

type TestNode = ReturnType<typeof node>;
type TestEdge = ReturnType<typeof edge>;

/** An editor whose graph can change while the lookups are in flight: the lookup of `m.A` edits it, then answers. */
async function startWhileEditing(initial: EditorGraph<TestNode, TestEdge>, edit: (graph: EditorGraph<TestNode, TestEdge>) => EditorGraph<TestNode, TestEdge>, definition: typeof registered | undefined = registered) {
    let current = initial;
    const result = await refreshNodeDefinitions(initial.nodes, async () => {
        current = edit(current);
        return definition;
    }, 'all-or-nothing');
    return { result, latest: current, preparation: completePreparation(current, result) };
}

function prepared(preparation: Preparation<TestNode, TestEdge>): PreparedRun<TestNode, TestEdge> {
    assert.equal(isRefused(preparation), false, 'the preparation was refused');
    return preparation as PreparedRun<TestNode, TestEdge>;
}

describe('completePreparation', () => {
    const start = () => ({ nodes: [node('a', 'm.A'), node('b', 'm.A')], edges: [edge('e1', 'a', 'b')] });

    it('applies the fetched definitions to the graph and reports that the nodes changed', async () => {
        const { preparation } = await startWhileEditing(start(), (graph) => graph);
        const run = prepared(preparation);
        assert.equal(run.nodes[0].data.description, 'fresh');
        assert.equal(run.nodes[1].data.description, 'fresh');
        assert.equal(run.definitionsChanged, true);
    });

    it('keeps an edit made while the lookups were running instead of overwriting it with the old node', async () => {
        const { preparation } = await startWhileEditing(start(), (graph) => ({
            ...graph,
            nodes: graph.nodes.map((n) => (n.id === 'a' ? { ...n, data: { ...n.data, properties: { threshold: 7 }, title: 'Renamed' } } : n)),
        }));
        const run = prepared(preparation);
        assert.deepEqual(run.nodes[0].data.properties, { threshold: 7 });
        assert.equal(run.nodes[0].data.title, 'Renamed');
        assert.equal(run.nodes[0].data.description, 'fresh');
    });

    it('does not bring back a node deleted meanwhile and leaves a node added meanwhile as it is', async () => {
        const added = node('c', 'm.A', { description: 'mine', title: 'Added' });
        const { preparation } = await startWhileEditing(start(), (graph) => ({
            nodes: [...graph.nodes.filter((n) => n.id !== 'a'), added],
            edges: [],
        }));
        const run = prepared(preparation);
        assert.deepEqual(run.nodes.map((n) => n.id), ['b', 'c']);
        assert.equal(run.nodes[1].data.title, 'Added', 'what the user typed into the added node stays');
    });

    it('takes the nodes and the edges from the same moment, never nodes from before and edges from after', async () => {
        const { preparation, latest } = await startWhileEditing(start(), (graph) => ({
            nodes: [...graph.nodes, node('c', 'm.A')],
            edges: [...graph.edges, edge('e2', 'b', 'c')],
        }));
        const run = prepared(preparation);
        assert.equal(run.edges, latest.edges);
        const ids = new Set(run.nodes.map((n) => n.id));
        assert.equal(run.edges.every((e) => ids.has(e.source) && ids.has(e.target)), true, 'every edge connects nodes of the same graph');
    });

    it('returns the very same nodes when the definitions are already current', async () => {
        const fresh = { nodes: [node('a', 'm.A', { description: 'fresh', title: 'Registry title', outputs: { out: { name: 'out' } } })], edges: [] };
        const { preparation, latest } = await startWhileEditing(fresh, (graph) => graph);
        const run = prepared(preparation);
        assert.equal(run.nodes, latest.nodes);
        assert.equal(run.definitionsChanged, false);
    });

    it('lists the node types that are not registered so the start can refuse the nodes that would execute', async () => {
        const graph = { nodes: [node('a', 'm.A'), node('g', 'm.Gone')], edges: [] };
        const result = await refreshNodeDefinitions(graph.nodes, async (m) => (m === 'm.Gone' ? undefined : registered), 'all-or-nothing');
        const run = prepared(completePreparation(graph, result));
        assert.deepEqual(run.unregistered, ['m.Gone']);
        assert.equal(run.nodes[1], graph.nodes[1]);
    });

    it('refuses the start with the reason when the server could not be asked, and applies nothing', async () => {
        const graph = start();
        const result = await refreshNodeDefinitions(graph.nodes, async () => { throw new Error('Network Error'); }, 'all-or-nothing');
        const preparation = completePreparation(graph, result);
        assert.equal(isRefused(preparation), true);
        assert.match((preparation as { error: string }).error, /The current definition of m\.A could not be loaded because the API server could not be reached/);
    });

    it('refuses the start when a lookup never answers (timeout), so the start cannot silently do nothing', async () => {
        const graph = start();
        const result = await refreshNodeDefinitions(graph.nodes, () => new Promise<undefined>(() => {}), 'all-or-nothing', { timeoutMs: 20 });
        const preparation = completePreparation(graph, result);
        assert.equal(isRefused(preparation), true);
        assert.match((preparation as { error: string }).error, /m\.A.*could not be reached/);
    });

    describe('a node type that was not looked up', () => {
        const refusal = (preparation: Preparation<TestNode, TestEdge>) => (preparation as { error: string }).error;

        it('refuses the start when a node of a new type was added while the lookups ran', async () => {
            const { preparation } = await startWhileEditing(start(), (graph) => ({
                ...graph,
                nodes: [...graph.nodes, node('c', 'm.New')],
            }));
            assert.equal(isRefused(preparation), true);
            assert.equal(refusal(preparation), 'The workflow changed while it was being prepared. Try again.');
            assert.equal(refusal(preparation), WORKFLOW_CHANGED_WHILE_PREPARING_MESSAGE);
        });

        it('refuses the start when a node was changed to a type that was not looked up', async () => {
            const { preparation } = await startWhileEditing(start(), (graph) => ({
                ...graph,
                nodes: graph.nodes.map((n) => (n.id === 'a' ? node('a', 'm.New') : n)),
            }));
            assert.equal(refusal(preparation), WORKFLOW_CHANGED_WHILE_PREPARING_MESSAGE);
        });

        it('the refusal carries no lead-in, so the Run and the Play can each add their own', () => {
            assert.doesNotMatch(WORKFLOW_CHANGED_WHILE_PREPARING_MESSAGE, /^Could not start/);
        });

        it('proceeds when nodes were only moved, edited or given a type that was looked up', async () => {
            const { preparation } = await startWhileEditing(start(), (graph) => ({
                ...graph,
                nodes: [
                    ...graph.nodes.map((n) => ({ ...n, position: { x: 50, y: 60 } })),
                    node('c', 'm.A'),
                ],
            }));
            assert.equal(isRefused(preparation), false);
        });

        it('proceeds when a node was removed, even the last one of its type', async () => {
            const graph = { nodes: [node('a', 'm.A'), node('g', 'm.Gone')], edges: [] };
            const result = await refreshNodeDefinitions(graph.nodes, async (m) => (m === 'm.Gone' ? undefined : registered), 'all-or-nothing');
            const preparation = completePreparation({ nodes: [graph.nodes[0]], edges: [] }, result);
            assert.equal(isRefused(preparation), false);
        });

        it('proceeds with no change at all, including when a type turned out not to be registered', async () => {
            const graph = { nodes: [node('a', 'm.A'), node('g', 'm.Gone')], edges: [] };
            const result = await refreshNodeDefinitions(graph.nodes, async (m) => (m === 'm.Gone' ? undefined : registered), 'all-or-nothing');
            const run = prepared(completePreparation({ nodes: [...graph.nodes, node('g2', 'm.Gone')], edges: [] }, result));
            assert.deepEqual(run.unregistered, ['m.Gone']);
        });

        it('a lookup the server refused is reported as such, not as a changed workflow', async () => {
            const graph = start();
            const result = await refreshNodeDefinitions(graph.nodes, async () => { throw new Error('Network Error'); }, 'all-or-nothing');
            const preparation = completePreparation({ nodes: [...graph.nodes, node('c', 'm.New')], edges: [] }, result);
            assert.match(refusal(preparation), /could not be reached/);
        });
    });
});
