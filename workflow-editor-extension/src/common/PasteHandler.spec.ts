import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PastableEdge, PastableNode, preparePaste } from './PasteHandler';

function counter(start = 10): () => string {
    let next = start;
    return () => String(next++);
}

const loop: PastableNode = { id: 'loop', type: 'Loop', position: { x: 100, y: 100 }, width: 520, height: 320 };
const member: PastableNode = { id: 'member', type: 'BaseNode', parentNode: 'loop', position: { x: 40, y: 50 } };
const member2: PastableNode = { id: 'member2', type: 'BaseNode', parentNode: 'loop', position: { x: 240, y: 50 } };

describe('preparePaste', () => {
    it('gives plain nodes new ids, centres them on the target and remaps edges between them', () => {
        const edge: PastableEdge = { id: 'a-b', source: 'a', target: 'b' };
        const result = preparePaste<PastableNode, PastableEdge>({
            clipboard: {
                nodes: [
                    { id: 'a', type: 'BaseNode', position: { x: 0, y: 0 } },
                    { id: 'b', type: 'BaseNode', position: { x: 200, y: 100 } },
                ],
                edges: [edge, { id: 'a-x', source: 'a', target: 'x' }],
            },
            target: { x: 1000, y: 500 },
            existingNodes: [],
            nextId: counter(),
        });

        assert.deepEqual(result.nodes.map((n) => [n.id, n.position, n.selected]), [
            ['10', { x: 900, y: 450 }, true],
            ['11', { x: 1100, y: 550 }, true],
        ]);
        assert.deepEqual(result.edges, [{ id: '10-11', source: '10', target: '11' }]);
    });

    it('keeps members in the pasted loop whatever the clipboard order and moves only the loop', () => {
        const result = preparePaste<PastableNode, PastableEdge>({
            clipboard: { nodes: [member, member2, loop], edges: [] },
            target: { x: 1000, y: 1000 },
            existingNodes: [],
            nextId: counter(),
        });

        // The loop is the only top-level node, so its top-left corner lands on the target.
        assert.deepEqual(result.nodes.map((n) => n.id), ['12', '10', '11']);
        const [pastedLoop, pastedMember, pastedMember2] = result.nodes;
        assert.deepEqual(pastedLoop.position, { x: 1000, y: 1000 });
        assert.equal(pastedLoop.parentNode, undefined);
        assert.equal(pastedMember.parentNode, '12');
        assert.deepEqual(pastedMember.position, { x: 40, y: 50 });
        assert.equal(pastedMember2.parentNode, '12');
        assert.deepEqual(pastedMember2.position, { x: 240, y: 50 });
    });

    it('does not carry the old loop reference, including the parentId form', () => {
        const result = preparePaste<PastableNode, PastableEdge>({
            clipboard: {
                nodes: [loop, { id: 'member', type: 'BaseNode', parentId: 'loop', position: { x: 40, y: 50 } }],
                edges: [],
            },
            target: { x: 0, y: 0 },
            existingNodes: [],
            nextId: counter(),
        });

        const pastedMember = result.nodes.find((n) => n.id === '11');
        assert.equal(pastedMember?.parentNode, '10');
        assert.equal('parentId' in (pastedMember ?? {}), false);
    });

    it('lets a copied member join the loop on the canvas that is under the target', () => {
        const result = preparePaste<PastableNode, PastableEdge>({
            clipboard: { nodes: [member], edges: [] },
            target: { x: 300, y: 250 },
            existingNodes: [loop, member],
            nextId: counter(),
        });

        const [pasted] = result.nodes;
        assert.equal(pasted.parentNode, 'loop');
        assert.deepEqual(pasted.position, { x: 200, y: 150 });
    });

    it('makes a copied member top-level when the target is outside every loop', () => {
        const result = preparePaste<PastableNode, PastableEdge>({
            clipboard: { nodes: [member], edges: [] },
            target: { x: 2000, y: 2000 },
            existingNodes: [loop, member],
            nextId: counter(),
        });

        const [pasted] = result.nodes;
        assert.equal(pasted.parentNode, undefined);
        assert.deepEqual(pasted.position, { x: 2000, y: 2000 });
    });

    it('makes a copied member top-level when its loop is no longer on the canvas', () => {
        const result = preparePaste<PastableNode, PastableEdge>({
            clipboard: { nodes: [member], edges: [] },
            target: { x: 700, y: 800 },
            existingNodes: [],
            nextId: counter(),
        });

        const [pasted] = result.nodes;
        assert.equal(pasted.parentNode, undefined);
        assert.deepEqual(pasted.position, { x: 700, y: 800 });
    });

    it('centres a loop and a separate node on the target without counting member positions', () => {
        const result = preparePaste<PastableNode, PastableEdge>({
            clipboard: {
                nodes: [loop, member, { id: 'free', type: 'BaseNode', position: { x: 700, y: 100 } }],
                edges: [],
            },
            target: { x: 1000, y: 1000 },
            existingNodes: [],
            nextId: counter(),
        });

        // Top-level nodes span x 100..700 and y 100..100, so their centre (400, 100) moves to the target.
        const byId = new Map(result.nodes.map((n) => [n.id, n]));
        assert.deepEqual(byId.get('10')?.position, { x: 700, y: 1000 });
        assert.deepEqual(byId.get('11')?.position, { x: 40, y: 50 });
        assert.deepEqual(byId.get('12')?.position, { x: 1300, y: 1000 });
    });

    it('drops cached absolute positions so React Flow recomputes them', () => {
        const result = preparePaste<PastableNode, PastableEdge>({
            clipboard: { nodes: [{ id: 'a', position: { x: 0, y: 0 }, positionAbsolute: { x: 0, y: 0 } }], edges: [] },
            target: { x: 5, y: 5 },
            existingNodes: [],
            nextId: counter(),
        });

        assert.equal(result.nodes[0].positionAbsolute, undefined);
    });
});
