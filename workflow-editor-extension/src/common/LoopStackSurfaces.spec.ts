/**
 * Surfaces behind loop captions, icons and member badges: stacked loop tints at every nesting level the canvas shows.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    LOOP_MEMBER_BADGE_AMOUNT,
    LOOP_MEMBER_FILL_AMOUNT,
    loopStackSurfaces,
    loopTextSurfaces,
    loopTintCandidates,
} from './LoopStackSurfaces';
import { LOOP_FILL_ALPHA, MAX_LOOP_NESTING_LEVEL } from './LoopTint';
import { blendOver, contrastRatio } from './ThemeColor';

const accents = { secondary: '#705697', primary: '#9769dc', info: '#59a4f9', success: '#89d185' };

describe('loop tint constants', () => {
    it('pin the nesting depth and the box fill the styles rely on', () => {
        assert.equal(MAX_LOOP_NESTING_LEVEL, 3);
        assert.equal(LOOP_FILL_ALPHA, 0.16);
        assert.equal(LOOP_MEMBER_FILL_AMOUNT, 0.1);
        assert.equal(LOOP_MEMBER_BADGE_AMOUNT, 0.18);
    });
});

describe('loopTintCandidates', () => {
    it('orders the accents secondary, primary, info, success', () => {
        assert.deepEqual(loopTintCandidates(accents), ['#705697', '#9769dc', '#59a4f9', '#89d185']);
    });
});

describe('loopStackSurfaces', () => {
    it('has one surface per nesting level', () => {
        assert.equal(loopStackSurfaces('#363c50', accents).length, MAX_LOOP_NESTING_LEVEL + 1);
    });

    it('lays level 0 over the base and each later level over the one before', () => {
        const [first, second] = loopStackSurfaces('#363c50', accents);
        assert.equal(first, blendOver('#363c50', '#705697', 0.16));
        assert.equal(second, blendOver(first, '#9769dc', 0.16));
    });

    it('drifts further from the canvas colour the deeper the nesting', () => {
        const surfaces = loopStackSurfaces('#363c50', accents);
        const distances = surfaces.map(surface => contrastRatio(surface, '#363c50'));
        assert.ok(distances[0] < distances[distances.length - 1]);
    });

    it('skips a repeated accent so two levels never share a tint', () => {
        const same = { secondary: '#705697', primary: '#705697', info: '#59a4f9', success: '#89d185' };
        const [first, second] = loopStackSurfaces('#363c50', same);
        assert.equal(second, blendOver(first, '#59a4f9', 0.16));
    });
});

describe('loopTextSurfaces', () => {
    it('contains the deepest stacked surface of every base', () => {
        const surfaces = loopTextSurfaces(['#363c50', '#f5f5f5'], accents);
        for (const base of ['#363c50', '#f5f5f5']) {
            const stack = loopStackSurfaces(base, accents);
            assert.ok(surfaces.includes(stack[stack.length - 1]), `deepest surface on ${base}`);
        }
    });

    it('adds the member badge over the member node tint at the deepest level', () => {
        const surfaces = loopTextSurfaces(['#363c50'], accents);
        const deepest = loopStackSurfaces('#363c50', accents)[MAX_LOOP_NESTING_LEVEL];
        const member = blendOver(deepest, '#89d185', 0.1);
        assert.ok(surfaces.includes(blendOver(member, '#705697', 0.18)));
    });

    it('lists the loop box and the member badge per level and base', () => {
        assert.equal(loopTextSurfaces(['#363c50', '#f5f5f5'], accents).length, 2 * (MAX_LOOP_NESTING_LEVEL + 1) * 2);
    });
});
