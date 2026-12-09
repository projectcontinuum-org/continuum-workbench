/**
 * LoopPresentation tests — condition summary and loop-specific run message formatting.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    conditionSummary,
    conditionShortFormat,
    LOOP_COLLAPSED_MIN_WIDTH,
    LOOP_COLLAPSED_WIDTH,
    LOOP_HEADER_WIDTH_PARTS,
    loopCollapsedWidth,
    loopConditionChipText,
    loopIterationCountLabel,
    loopMemberCountLabel,
    loopNestingPresentation,
    loopNodeProgressMessage,
    loopTintColor,
    loopRunStatusMessage,
    loopVariableChipText,
} from './LoopPresentation';

describe('conditionSummary', () => {
    it('truncates long text with ellipsis', () => {
        assert.equal(conditionSummary('vars["page"] < 10 && vars["hasMore"] == true', 20), 'vars["page"] < 10 &&…');
    });

    it('returns full text when within limit', () => {
        const text = 'vars["x"] < 10';
        assert.equal(conditionSummary(text, 50), text);
    });

    it('returns empty for null/empty input', () => {
        assert.equal(conditionSummary('', 20), '');
        assert.equal(conditionSummary(null as any, 20), '');
        assert.equal(conditionSummary(undefined as any, 20), '');
    });
});

describe('loopConditionChipText', () => {
    it('prefixes the condition and truncates long expressions', () => {
        assert.equal(
            loopConditionChipText('vars["hasMore"] == true', 15),
            'while vars["hasMore"]…',
        );
    });
});

describe('loopMemberCountLabel', () => {
    it('uses the singular form for one member', () => {
        assert.equal(loopMemberCountLabel(1), '1 node inside');
    });

    it('reports the number of hidden members', () => {
        assert.equal(loopMemberCountLabel(3), '3 nodes inside');
    });
});

describe('loopNestingPresentation', () => {
    it('keeps the outer fill subtle and increases nesting contrast in small steps', () => {
        const outer = loopNestingPresentation(0);
        const inner = loopNestingPresentation(1);
        const deeper = loopNestingPresentation(2);
        const deepest = loopNestingPresentation(3);
        assert.ok(outer.fillOpacity < 0.12);
        assert.ok(inner.fillOpacity - outer.fillOpacity < 0.02);
        assert.ok(deeper.fillOpacity - inner.fillOpacity < 0.02);
        assert.ok(deepest.fillOpacity - deeper.fillOpacity < 0.02);
        assert.ok(outer.borderOpacity < inner.borderOpacity);
        assert.ok(inner.borderOpacity < deeper.borderOpacity);
        assert.ok(deeper.borderOpacity < deepest.borderOpacity);
        assert.ok(outer.borderWidth < inner.borderWidth);
        assert.ok(inner.borderWidth < deeper.borderWidth);
        assert.ok(deeper.borderWidth < deepest.borderWidth);
    });

    it('caps deeper nesting styling and normalizes invalid depths', () => {
        assert.deepEqual(loopNestingPresentation(3), loopNestingPresentation(30));
        assert.equal(loopNestingPresentation(30).level, 3);
        assert.equal(loopNestingPresentation(-1).level, 0);
        assert.equal(loopNestingPresentation(Number.NaN).level, 0);
    });
});

describe('loopTintColor', () => {
    const accents = ['#705697', '#705697', '#59a4f9', '#89d185'];

    it('gives each of the first levels its own colour when the theme repeats one', () => {
        const tints = [0, 1, 2].map(level => loopTintColor(accents, level));
        assert.deepEqual(tints, ['#705697', '#59a4f9', '#89d185']);
    });

    it('treats the same colour written differently as one colour', () => {
        assert.equal(loopTintColor(['#FFF', '#ffffff', 'rgb(0, 0, 0)'], 1), 'rgb(0, 0, 0)');
    });

    it('wraps around past the last distinct colour and normalises invalid levels', () => {
        assert.equal(loopTintColor(accents, 3), '#705697');
        assert.equal(loopTintColor(accents, -2), '#705697');
        assert.equal(loopTintColor(accents, Number.NaN), '#705697');
    });

    it('keeps unparsable candidates as they are', () => {
        assert.equal(loopTintColor(['var(--a)', 'var(--b)'], 1), 'var(--b)');
    });
});

describe('loopVariableChipText', () => {
    it('formats strings as quoted JSON and retains primitive values', () => {
        assert.equal(loopVariableChipText('cursor', 'p3'), 'cursor = "p3"');
        assert.equal(loopVariableChipText('hasMore', true), 'hasMore = true');
        assert.equal(loopVariableChipText('pageCount', 3), 'pageCount = 3');
    });
});

describe('loopRunStatusMessage', () => {
    it('uses the backend completion wording for SUCCESS', () => {
        assert.equal(loopRunStatusMessage('SUCCESS', 3), 'Finished after 3 iterations');
    });

    it('uses singular "iteration" for count 1', () => {
        assert.equal(loopRunStatusMessage('SUCCESS', 1), 'Finished after 1 iteration');
    });

    it('says "Failed on iteration N"', () => {
        assert.equal(loopRunStatusMessage('FAILED', 5), 'Failed on iteration 5');
    });

    it('uses generic format for other statuses', () => {
        assert.equal(loopRunStatusMessage('RUNNING', 2), 'RUNNING at iteration 2');
    });
});

describe('loopNodeProgressMessage', () => {
    it('keeps structured count labels unchanged when progress wording changes or is omitted', () => {
        const countLabel = loopIterationCountLabel(2, 5);
        assert.equal(countLabel, 'Iteration 2 of 5');
        assert.equal(loopNodeProgressMessage('BUSY', 'Iteration 2 of 5', 2, 5), 'Iteration 2 of 5');
        assert.equal(loopNodeProgressMessage('BUSY', 'Processing current batch', 2, 5), 'Processing current batch');
        assert.equal(loopNodeProgressMessage('BUSY', undefined, 2, 5), null);
        assert.equal(loopIterationCountLabel(2, 5), countLabel);
    });

    it('preserves received progress text verbatim as explanatory detail', () => {
        const detail = 'Finished after 1 iterations';
        assert.equal(loopNodeProgressMessage('SUCCESS', detail, 1, 5), detail);
        assert.equal(
            loopNodeProgressMessage('WARNING', 'Stopped at the limit of 3 iterations'),
            'Stopped at the limit of 3 iterations',
        );
    });

    it('does not infer a count label from legacy-looking message text when fields are absent', () => {
        const detail = 'Iteration 4 of 8';
        assert.equal(loopIterationCountLabel(undefined, undefined), null);
        assert.equal(loopNodeProgressMessage('BUSY', detail), detail);
    });
});

describe('loopIterationCountLabel', () => {
    it('formats the iteration and effective maximum from structured values', () => {
        assert.equal(loopIterationCountLabel(2, 5), 'Iteration 2 of 5');
    });

    it('shows a structured count when the effective maximum is unavailable', () => {
        assert.equal(loopIterationCountLabel(2), 'Iteration 2');
    });

    it('returns no count when iterationCount is absent or invalid', () => {
        assert.equal(loopIterationCountLabel(), null);
        assert.equal(loopIterationCountLabel(Number.NaN, 5), null);
    });
});

describe('conditionShortFormat', () => {
    it('formats a simple equality condition', () => {
        const parsed = { variable: 'hasMore', operator: '==', literalValue: true };
        assert.equal(conditionShortFormat(parsed as any), 'vars["hasMore"] == true');
    });

    it('formats a comparison with string literal', () => {
        const parsed = { variable: 'name', operator: '>=', literalValue: 'start' };
        assert.equal(conditionShortFormat(parsed as any), 'vars["name"] >= "start"');
    });

    it('returns null for null input', () => {
        assert.equal(conditionShortFormat(null), null);
    });
});

describe('loopCollapsedWidth', () => {
    it('the minimum is the sum of the named header parts', () => {
        assert.equal(LOOP_COLLAPSED_MIN_WIDTH, Object.values(LOOP_HEADER_WIDTH_PARTS).reduce((a, b) => a + b, 0));
        assert.ok(LOOP_COLLAPSED_MIN_WIDTH > 300);
    });
    it('shrinks wide loops to the preferred width', () => {
        assert.equal(loopCollapsedWidth(1100), LOOP_COLLAPSED_WIDTH);
    });
    it('never goes below the minimum: a smaller stored width is lifted for display', () => {
        assert.equal(loopCollapsedWidth(260), LOOP_COLLAPSED_MIN_WIDTH);
        assert.equal(loopCollapsedWidth(0), LOOP_COLLAPSED_MIN_WIDTH);
    });
    it('keeps a width between the minimum and the preferred width', () => {
        assert.equal(loopCollapsedWidth(LOOP_COLLAPSED_MIN_WIDTH + 1), Math.min(LOOP_COLLAPSED_MIN_WIDTH + 1, LOOP_COLLAPSED_WIDTH));
    });
});
