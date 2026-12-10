import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyCache } from './PartialRunCache';
import { normalizeWorkflowForRequest } from './WorkflowRequestModel';
import { serializeWorkflowFile } from './WorkflowFileFormat';

/**
 * The fields the platform's workflow model has no default for (from `ContinuumWorkflowModel`: the workflow, its nodes,
 * their positions and data, and the edges). Written out here on purpose, independently of the code under test.
 */
const REQUIRED = {
    workflow: ['name', 'version'],
    node: ['id', 'type', 'position', 'data', 'width', 'height', 'selected'],
    position: ['x', 'y'],
    data: ['description', 'title', 'nodeModel'],
    edge: ['id', 'source', 'target', 'sourceHandle', 'targetHandle'],
} as const;

type Loose = Record<string, any>;

function missingRequired(workflow: Loose): string[] {
    const problems: string[] = [];
    const check = (where: string, value: Loose | undefined, fields: readonly string[]) => {
        fields.forEach((field) => {
            if (value?.[field] === undefined || value?.[field] === null) problems.push(`${where}.${field}`);
        });
    };
    check('workflow', workflow, REQUIRED.workflow);
    (workflow.nodes ?? []).forEach((node: Loose) => {
        check(`node ${node.id}`, node, REQUIRED.node);
        check(`node ${node.id}.position`, node.position, REQUIRED.position);
        check(`node ${node.id}.data`, node.data, REQUIRED.data);
    });
    (workflow.edges ?? []).forEach((edge: Loose) => check(`edge ${edge.id}`, edge, REQUIRED.edge));
    return problems;
}

/** A node as the palette drop creates it: a registered definition, a position, no `selected`, no measured size. */
function droppedNode(id: string): Loose {
    return {
        id,
        type: 'BaseNode',
        position: { x: 10, y: 20 },
        data: { id: 'a.B', title: 'B', description: 'does b', nodeModel: 'a.B', inputs: { in: { name: 'in', contentType: 'x' } } },
    };
}

function deepFreeze<T>(value: T): T {
    if (value && typeof value === 'object') {
        Object.values(value).forEach(deepFreeze);
        Object.freeze(value);
    }
    return value;
}

describe('normalizeWorkflowForRequest: the palette-drop case', () => {
    const workflow = { name: 'p/a.cwf', version: 1, active: false, nodes: [droppedNode('1')], edges: [] };

    it('is refused by the model before and complete after', () => {
        assert.deepEqual(missingRequired(workflow).sort(), ['node 1.height', 'node 1.selected', 'node 1.width']);
        assert.deepEqual(missingRequired(normalizeWorkflowForRequest(workflow)), []);
    });
    it('fills a node that was never selected or measured and keeps what it had', () => {
        const [node] = normalizeWorkflowForRequest(workflow).nodes;
        assert.equal(node.selected, false);
        assert.equal(node.width, 0);
        assert.equal(node.height, 0);
        assert.deepEqual(node.position, { x: 10, y: 20 });
        assert.equal(node.type, 'BaseNode');
        assert.deepEqual(node.data, workflow.nodes[0].data);
    });
});

describe('normalizeWorkflowForRequest: required fields', () => {
    it('fills a node without position, size, selection, type and data', () => {
        const normalized = normalizeWorkflowForRequest({ name: 'a.cwf', version: 1, nodes: [{ id: '1' }], edges: [] });
        assert.deepEqual(normalized.nodes[0], {
            id: '1', type: '', width: 0, height: 0, selected: false,
            position: { x: 0, y: 0 },
            data: { description: '', title: '', nodeModel: '' },
        });
        assert.deepEqual(missingRequired(normalized), []);
    });
    it('fills a position that lacks a coordinate and keeps the other', () => {
        const [node] = normalizeWorkflowForRequest({ name: 'a', version: 1, nodes: [{ id: '1', position: { x: 7 } }], edges: [] }).nodes;
        assert.deepEqual(node.position, { x: 7, y: 0 });
    });
    it('treats null like absent', () => {
        const [node] = normalizeWorkflowForRequest({
            name: 'a', version: 1,
            nodes: [{ id: '1', selected: null, width: null, height: null, position: null, type: null, data: null }], edges: [],
        }).nodes;
        assert.equal(node.selected, false);
        assert.equal(node.width, 0);
        assert.deepEqual(node.position, { x: 0, y: 0 });
        assert.equal(node.type, '');
        assert.deepEqual(node.data, { description: '', title: '', nodeModel: '' });
    });
    it('fills an edge without handles, including null handles, and keeps the ones it has', () => {
        const edges = normalizeWorkflowForRequest({
            name: 'a', version: 1, nodes: [],
            edges: [
                { id: 'e1', source: '1', target: '2' },
                { id: 'e2', source: '1', target: '2', sourceHandle: null, targetHandle: null },
                { id: 'e3', source: '1', target: '2', sourceHandle: 'out' },
            ],
        }).edges;
        assert.deepEqual(edges.map((e: Loose) => [e.sourceHandle, e.targetHandle]), [['', ''], ['', ''], ['out', '']]);
    });
    it('fills the workflow name and version when they are missing and keeps them otherwise', () => {
        const empty = normalizeWorkflowForRequest({ nodes: [], edges: [] } as Loose);
        assert.equal(empty.name, '');
        assert.equal(empty.version, 0);
        const given = normalizeWorkflowForRequest({ name: 'x/y.cwf', version: 1, nodes: [], edges: [] });
        assert.equal(given.name, 'x/y.cwf');
        assert.equal(given.version, 1);
    });
    it('accepts a workflow without nodes or edges', () => {
        const normalized: Loose = normalizeWorkflowForRequest({ name: 'a', version: 1 });
        assert.deepEqual(normalized.nodes, []);
        assert.deepEqual(normalized.edges, []);
    });
    it('fills the data fields the model requires and keeps the given ones', () => {
        const [node] = normalizeWorkflowForRequest({ name: 'a', version: 1, nodes: [{ id: '1', data: { nodeModel: 'm.X', title: 'T' } }], edges: [] }).nodes;
        assert.deepEqual(node.data, { nodeModel: 'm.X', title: 'T', description: '' });
    });
});

describe('normalizeWorkflowForRequest: values the editor has are kept', () => {
    it('keeps every given value, extra fields and the optional ones', () => {
        const node = {
            id: '3', type: 'Loop', position: { x: 1.5, y: -2 }, positionAbsolute: { x: 9, y: 9 }, dragging: false, parentId: 'L',
            selected: true, width: 520, height: 320, style: { width: 520 },
            data: {
                id: 'org.Loop', nodeModel: 'org.Loop', title: 'Loop', subTitle: 's', description: 'd', icon: '<svg/>',
                collapsed: true, properties: { a: 1 }, propertiesSchema: { type: 'object' }, propertiesUISchema: {},
                inputs: { in: { name: 'in', contentType: 'x' } }, outputs: {}, status: 'SUCCESS', retryOptions: { maximumAttempts: 2 },
            },
        };
        const edge = { id: 'e', source: '1', target: '3', sourceHandle: 'out', targetHandle: 'in', type: 'BaseEdge', animated: true, selected: true, data: { status: 'DELIVERED' } };
        const normalized = normalizeWorkflowForRequest({ name: 'a.cwf', version: 1, active: true, nodes: [node], edges: [edge] });
        assert.deepEqual(normalized.nodes[0], node);
        assert.deepEqual(normalized.edges[0], edge);
        assert.equal(normalized.active, true);
    });
    it('never invents the optional fields the model has a default for', () => {
        const [node] = normalizeWorkflowForRequest({ name: 'a', version: 1, nodes: [droppedNode('1')], edges: [] }).nodes;
        for (const field of ['properties', 'propertiesSchema', 'propertiesUISchema', 'outputs', 'status', 'retryOptions', 'collapsed']) {
            assert.equal(field in node.data, false, field);
        }
        for (const field of ['parentId', 'positionAbsolute', 'dragging']) {
            assert.equal(field in node, false, field);
        }
    });
    it('drops an explicit null the model refuses for fields it has a default for', () => {
        const normalized = normalizeWorkflowForRequest({
            name: 'a', version: 1, active: null,
            nodes: [{ id: '1', data: { description: 'd', title: 't', nodeModel: 'm', properties: null, propertiesSchema: null, propertiesUISchema: null, icon: null } }],
            edges: [],
        } as Loose);
        assert.equal('active' in normalized, false);
        const data = normalized.nodes[0].data;
        assert.deepEqual(Object.keys(data).sort(), ['description', 'icon', 'nodeModel', 'title']);
        assert.equal(data.icon, null);
    });
    it('is idempotent', () => {
        const once = normalizeWorkflowForRequest({ name: 'a', version: 1, nodes: [{ id: '1' }], edges: [{ id: 'e', source: '1', target: '1' }] });
        assert.deepEqual(normalizeWorkflowForRequest(once), once);
    });
});

describe('normalizeWorkflowForRequest: the editor keeps its own state', () => {
    const build = () => ({
        name: 'a.cwf', version: 1, active: false,
        nodes: [droppedNode('1'), { id: '2', position: { x: 1 } }],
        edges: [{ id: 'e', source: '1', target: '2' }],
    });

    it('does not change its input (a frozen workflow is accepted and stays equal)', () => {
        const frozen = deepFreeze(build());
        const before = JSON.stringify(frozen);
        normalizeWorkflowForRequest(frozen);
        assert.equal(JSON.stringify(frozen), before);
        assert.deepEqual(frozen, build());
    });
    it('answers copies, so the editor objects never gain a field', () => {
        const workflow = build();
        const normalized = normalizeWorkflowForRequest(workflow);
        assert.notEqual(normalized, workflow);
        assert.notEqual(normalized.nodes[0], workflow.nodes[0]);
        assert.equal('selected' in workflow.nodes[0], false);
        assert.equal('sourceHandle' in workflow.edges[0], false);
    });
    it('leaves the saved file as the editor writes it: no defaults and no run state', () => {
        const workflow = build();
        const written = serializeWorkflowFile(workflow as never, emptyCache);
        normalizeWorkflowForRequest(workflow);
        assert.equal(serializeWorkflowFile(workflow as never, emptyCache), written);
        const saved = JSON.parse(written);
        assert.equal('selected' in saved.workflow.nodes[0], false);
        assert.equal('width' in saved.workflow.nodes[0], false);
        assert.equal('sourceHandle' in saved.workflow.edges[0], false);
        assert.deepEqual(saved.nodeToOutputsMap, {});
    });
});
