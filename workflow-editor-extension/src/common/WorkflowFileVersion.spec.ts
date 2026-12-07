import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    isSupportedVersion,
    SupportedVersionRange,
    UnsupportedWorkflowVersionError,
    unsupportedFileVersionReason,
    workflowVersionOrDefault,
} from './WorkflowFileVersion';

// @continuum/core is not imported at runtime here: its compiled output uses extensionless imports that node:test
// cannot load. The range is injected instead, and a wide one is used so the tests stay meaningful while the real
// range has a single version (min == max).
const WIDE: SupportedVersionRange = { min: 2, max: 4 };
const SINGLE: SupportedVersionRange = { min: 1, max: 1 };

test('every version inside the range, both ends included, can be opened', () => {
    for (const version of [2, 3, 4]) {
        assert.equal(unsupportedFileVersionReason(version, WIDE, 'a.cwf'), undefined);
        assert.equal(isSupportedVersion(version, WIDE), true);
    }
    assert.equal(unsupportedFileVersionReason(1, SINGLE, 'a.cwf'), undefined);
});

test('a file without a version (written before the field existed) can be opened', () => {
    assert.equal(unsupportedFileVersionReason(undefined, WIDE, 'a.cwf'), undefined);
});

test('a null version is refused as an unreadable version rather than treated as missing', () => {
    const reason = unsupportedFileVersionReason(null, WIDE, 'a.cwf') ?? '';
    assert.match(reason, /unreadable workflow format version/);
});

test('a version below the minimum is refused, naming file, found version and supported range', () => {
    const reason = unsupportedFileVersionReason(1, WIDE, 'flow.cwf') ?? '';
    assert.match(reason, /flow\.cwf/);
    assert.match(reason, /format version 1,/);
    assert.match(reason, /versions 2 to 4/);
    assert.match(reason, /left unchanged/);
    assert.equal(isSupportedVersion(1, WIDE), false);
    assert.notEqual(unsupportedFileVersionReason(0, SINGLE, 'a.cwf'), undefined);
    assert.notEqual(unsupportedFileVersionReason(-3, SINGLE, 'a.cwf'), undefined);
});

test('a version above the maximum is refused, naming file, found version and supported range', () => {
    const reason = unsupportedFileVersionReason(5, WIDE, 'flow.cwf') ?? '';
    assert.match(reason, /flow\.cwf/);
    assert.match(reason, /format version 5,/);
    assert.match(reason, /versions 2 to 4/);
    assert.match(unsupportedFileVersionReason(2, SINGLE, 'a.cwf') ?? '', /only supports version 1\./);
});

test('a version that is not a whole number is refused', () => {
    assert.notEqual(unsupportedFileVersionReason(2.5, WIDE, 'a.cwf'), undefined);
    assert.equal(isSupportedVersion(2.5, WIDE), false);
});

test('a version that is not a number is refused as unreadable and never echoed', () => {
    const reason = unsupportedFileVersionReason('<b>two</b>', WIDE, 'a.cwf') ?? '';
    assert.match(reason, /it has an unreadable workflow format version, but/);
    assert.doesNotMatch(reason, /<b>/);
    assert.notEqual(unsupportedFileVersionReason({ v: 2 }, WIDE, 'a.cwf'), undefined);
    assert.notEqual(unsupportedFileVersionReason('2', WIDE, 'a.cwf'), undefined);
    assert.equal(isSupportedVersion('2', WIDE), false);
});

test('a workflow keeps its own version and gets the default only when it has none', () => {
    assert.equal(workflowVersionOrDefault(2, 4), 2);
    assert.equal(workflowVersionOrDefault(4, 4), 4);
    assert.equal(workflowVersionOrDefault(undefined, 4), 4);
    assert.equal(workflowVersionOrDefault(null, 4), 4);
});

test('the refusal error is recognisable and carries the reason', () => {
    const error = new UnsupportedWorkflowVersionError('nope');
    assert.ok(error instanceof UnsupportedWorkflowVersionError);
    assert.ok(error instanceof Error);
    assert.equal(error.message, 'nope');
});
