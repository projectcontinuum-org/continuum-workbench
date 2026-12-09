/**
 * Presentation helpers for loop nodes on the canvas and in run views.
 * Pure functions — no React, no dependencies on the platform stack.
 */

import { fitsBuilder, formatCondition, parseCondition } from './LoopConditionQuery';
import { MAX_LOOP_NESTING_LEVEL } from './LoopTint';

export { loopTintColor } from './LoopTint';

export const LOOP_COLLAPSED_HEIGHT = 112;
/**
 * Widths (px) of the parts of a collapsed loop's header, worst case, taken from the header styles:
 * border + padding, icon and a long id (`#loop-12`), the status badge with its longest label and an iteration count
 * ("Not requested (99/100)"), the offline warning icon, collapse/expand, view-outputs + play/reset, settings, and the gaps between them.
 */
export const LOOP_HEADER_WIDTH_PARTS = {
    frameAndPadding: 25,
    identityIconAndId: 83,
    identityToActionsGap: 8,
    statusBadgeWithLabel: 150,
    collapseButton: 30,
    runActions: 54,
    offlineIcon: 24,
    settingsButton: 30,
    actionGaps: 12,
} as const;

/** Narrowest a collapsed loop may be drawn: everything in the header fits inside the box in every state. */
export const LOOP_COLLAPSED_MIN_WIDTH = Object.values(LOOP_HEADER_WIDTH_PARTS).reduce((sum, part) => sum + part, 0);
/** Preferred width of a collapsed loop (never below the minimum). */
export const LOOP_COLLAPSED_WIDTH = Math.max(LOOP_COLLAPSED_MIN_WIDTH, 400);

/**
 * A collapsed loop is drawn at its preferred width, but never narrower than the header needs and never wider than its
 * expanded width unless the header needs more. A stored size below the minimum is lifted here, for display only.
 */
export function loopCollapsedWidth(expandedWidth: number): number {
    return Math.max(LOOP_COLLAPSED_MIN_WIDTH, Math.min(expandedWidth, LOOP_COLLAPSED_WIDTH));
}

export interface LoopNestingPresentation {
    level: number;
    fillOpacity: number;
    borderOpacity: number;
    borderWidth: number;
}

const LOOP_NESTING_STYLES: LoopNestingPresentation[] = [
    { level: 0, fillOpacity: 0.1, borderOpacity: 0.62, borderWidth: 2 },
    { level: 1, fillOpacity: 0.115, borderOpacity: 0.72, borderWidth: 2.1 },
    { level: 2, fillOpacity: 0.13, borderOpacity: 0.82, borderWidth: 2.25 },
    { level: 3, fillOpacity: 0.14, borderOpacity: 0.9, borderWidth: 2.5 },
];

/** Increase nested Loop contrast gradually while keeping the node contents visually prominent. */
export function loopNestingPresentation(depth: number): LoopNestingPresentation {
    const level = Number.isFinite(depth) ? Math.min(MAX_LOOP_NESTING_LEVEL, Math.max(0, Math.floor(depth))) : 0;
    return LOOP_NESTING_STYLES[level];
}

/** Condition text truncated to fit inside a small badge/header area. */
export function conditionSummary(text: string, maxLength: number): string {
    if (!text) return '';
    return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

/** Text shown in the compact condition chip; the tooltip keeps the full expression. */
export function loopConditionChipText(conditionText: string, maxLength: number): string {
    return `while ${conditionSummary(conditionText, maxLength)}`;
}

/** Description of the nodes hidden by a collapsed Loop. */
export function loopMemberCountLabel(memberCount: number): string {
    const count = Number.isFinite(memberCount) ? Math.max(0, Math.floor(memberCount)) : 0;
    return `${count} ${count === 1 ? 'node' : 'nodes'} inside`;
}

/** Render values as readable JSON without losing string quotation marks. */
export function loopVariableChipText(name: string, value: unknown): string {
    const formattedValue = typeof value === 'string'
        ? JSON.stringify(value)
        : JSON.stringify(value) ?? String(value);
    return `${name} = ${formattedValue}`;
}

/** Whether a loop's condition fits the builder shape — shown in tooltip / label. */
export function conditionFitsBuilder(conditionText: string): boolean {
    return fitsBuilder(conditionText);
}

/** Short format of a parsed condition for display when the builder is available. */
export function conditionShortFormat(parsed: ReturnType<typeof parseCondition>): string | null {
    if (!parsed) return null;
    return formatCondition(parsed);
}

/** Normalize the loop's run message without hiding backend warning or failure details. */
export function loopRunStatusMessage(status: string, iterationCount: number): string {
    if (status === 'SUCCESS') {
        return finishedIterationsMessage(iterationCount);
    }
    if (status === 'FAILED') {
        return `Failed on iteration ${iterationCount}`;
    }
    return `${status} at iteration ${iterationCount}`;
}

/** Format a count only from structured runtime values, never from progress text. */
export function loopIterationCountLabel(iterationCount?: number, maxIterations?: number): string | null {
    if (!isCount(iterationCount)) return null;
    if (isCount(maxIterations)) return `Iteration ${iterationCount} of ${maxIterations}`;
    return `Iteration ${iterationCount}`;
}

/** Preserve progress text as explanatory detail without interpreting or rewriting it. */
export function loopNodeProgressMessage(
    _status: string,
    message?: string | null,
    _iterationCount?: number,
    _maxIterations?: number,
): string | null {
    return message ?? null;
}

function finishedIterationsMessage(count: number): string {
    return `Finished after ${count} iteration${count === 1 ? '' : 's'}`;
}

function isCount(value: number | undefined): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
