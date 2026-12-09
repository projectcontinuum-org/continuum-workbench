import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clampLoopSize, LOOP_COLLAPSED_MIN_SIZE, loopDisplaySize, loopExpandedDrawnSize, loopMinimumSize, loopStoredSize } from './LoopCanvasOperations';
import { LOOP_COLLAPSED_HEIGHT, LOOP_COLLAPSED_MIN_WIDTH, loopCollapsedWidth } from './LoopPresentation';
import type { NodeLike } from './LoopTopology';

const small: NodeLike[] = [{ id: 'loop', type: 'Loop', position: { x: 0, y: 0 }, width: 260, height: 130, style: { width: 260, height: 130 } }];
const g = (nodes: NodeLike[]) => ({ nodes, edges: [] });

describe('the loop resize minimum', () => {
    it('is the collapsed box: width and height', () => {
        assert.deepEqual(LOOP_COLLAPSED_MIN_SIZE, { width: LOOP_COLLAPSED_MIN_WIDTH, height: LOOP_COLLAPSED_HEIGHT });
        assert.equal(loopCollapsedWidth(5000) >= LOOP_COLLAPSED_MIN_SIZE.width, true);
    });

    it('clamps a smaller size up to the collapsed minimum', () => {
        assert.deepEqual(clampLoopSize({ width: 100, height: 50 }), LOOP_COLLAPSED_MIN_SIZE);
        assert.deepEqual(clampLoopSize({ width: 900, height: 600 }), { width: 900, height: 600 });
    });

    it('an empty loop gets the collapsed minimum as its resize minimum', () => {
        const minimum = loopMinimumSize('loop', g(small));
        assert.equal(minimum.width, LOOP_COLLAPSED_MIN_WIDTH);
        assert.equal(minimum.height >= LOOP_COLLAPSED_HEIGHT, true);
    });

    it('a member-derived minimum that is larger wins', () => {
        const nodes: NodeLike[] = [...small, { id: 'm', type: 'BaseNode', parentId: 'loop', position: { x: 500, y: 300 }, width: 300, height: 80 }];
        assert.deepEqual(loopMinimumSize('loop', g(nodes)), { width: 824, height: 452 });
        assert.deepEqual(clampLoopSize({ width: 10, height: 10 }, { width: 824, height: 452 }), { width: 824, height: 452 });
    });

    it('a saved size below the minimum is lifted for display and the stored size is untouched', () => {
        assert.deepEqual(loopExpandedDrawnSize('loop', g(small)), { width: LOOP_COLLAPSED_MIN_WIDTH, height: 130 });
        assert.deepEqual(loopStoredSize('loop', g(small)), { width: 260, height: 130 });
        assert.equal(loopDisplaySize('loop', g(small)).width, LOOP_COLLAPSED_MIN_WIDTH);
    });

    it('applies to nested loops too', () => {
        const nodes: NodeLike[] = [
            { id: 'outer', type: 'Loop', position: { x: 0, y: 0 }, width: 900, height: 600 },
            { id: 'inner', type: 'Loop', parentId: 'outer', position: { x: 10, y: 10 }, width: 200, height: 60 },
        ];
        assert.deepEqual(loopExpandedDrawnSize('inner', g(nodes)), { width: LOOP_COLLAPSED_MIN_WIDTH, height: LOOP_COLLAPSED_HEIGHT });
        assert.equal(loopMinimumSize('outer', g(nodes)).width >= LOOP_COLLAPSED_MIN_WIDTH, true);
        assert.equal(loopMinimumSize('outer', g(nodes)).width, Math.max(LOOP_COLLAPSED_MIN_WIDTH, 10 + 200 + 24));
    });
});
