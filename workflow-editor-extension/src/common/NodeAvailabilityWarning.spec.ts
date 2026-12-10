import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    affectedNodeCount, applyCheckOutcome, availabilityLabelLookup, availabilityRunNote, availabilitySummary, buildAvailabilityWarning, collectNodeModels,
    INITIAL_CHECK_STATE, nextBannerExpanded, nodeModelIndex, nodeModelsKey, planCheck, resetCheckState, sameNodeModelIndex, unavailableLabelsByModel,
    type UnavailableNodeEntry,
} from './NodeAvailabilityWarning';

const node = (id: string, nodeModel: string, title?: string) => ({ id, data: { nodeModel, title } });

test('collects each node type id once, in first-seen order', () => {
    const nodes = [node('1', 'a.A'), node('2', 'b.B'), node('3', 'a.A'), { id: '4', data: null }];
    assert.deepEqual(collectNodeModels(nodes), ['a.A', 'b.B']);
});

test('the key does not depend on the order of the ids', () => {
    assert.equal(nodeModelsKey(['b', 'a']), nodeModelsKey(['a', 'b']));
    assert.notEqual(nodeModelsKey(['a']), nodeModelsKey(['a', 'b']));
});

test('no entries when every node type is live', () => {
    const nodes = [node('1', 'a.A')];
    assert.deepEqual(buildAvailabilityWarning(nodes, [{ nodeId: 'a.A', status: 'LIVE' }]), []);
});

test('expired and unregistered types are listed with a reason, live ones are not', () => {
    const nodes = [node('1', 'a.A', 'First'), node('2', 'b.B', 'Second'), node('3', 'c.C')];
    const entries = buildAvailabilityWarning(nodes, [
        { nodeId: 'a.A', status: 'EXPIRED' },
        { nodeId: 'b.B', status: 'LIVE' },
        { nodeId: 'c.C', status: 'UNKNOWN' },
    ]);
    assert.deepEqual(entries.map((e) => [e.nodeModel, e.label, e.reason]), [
        ['a.A', 'First', 'registration expired'],
        ['c.C', 'c.C', 'not registered'],
    ]);
});

test('several nodes of one type give one entry with a count', () => {
    const nodes = [node('1', 'a.A', 'One'), node('2', 'a.A', 'Two')];
    const entries = buildAvailabilityWarning(nodes, [{ nodeId: 'a.A', status: 'EXPIRED' }]);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].count, 2);
    assert.equal(entries[0].label, 'One');
});

test('a type missing from the answer or with an unexpected status is not reported', () => {
    const nodes = [node('1', 'a.A'), node('2', 'b.B')];
    assert.deepEqual(buildAvailabilityWarning(nodes, [{ nodeId: 'b.B', status: 'SOMETHING_NEW' }]), []);
});

test('the summary counts affected nodes, not node types', () => {
    const nodes = [node('1', 'a.A'), node('2', 'a.A'), node('3', 'c.C')];
    const entries = buildAvailabilityWarning(nodes, [{ nodeId: 'a.A', status: 'EXPIRED' }, { nodeId: 'c.C', status: 'UNKNOWN' }]);
    assert.equal(affectedNodeCount(entries), 3);
    assert.equal(availabilitySummary(entries), '3 nodes in this workflow are not live');
    assert.equal(availabilitySummary(entries.slice(1)), '1 node in this workflow is not live');
});

test('the banner collapses again once the warning clears', () => {
    const entries = buildAvailabilityWarning([node('1', 'a.A')], [{ nodeId: 'a.A', status: 'EXPIRED' }]);
    assert.equal(nextBannerExpanded(true, entries), true);
    assert.equal(nextBannerExpanded(false, entries), false);
    assert.equal(nextBannerExpanded(true, []), false);
});

test('offline icon text is given per node type with its reason', () => {
    const entries = buildAvailabilityWarning([node('1', 'a.A'), node('2', 'c.C')], [
        { nodeId: 'a.A', status: 'EXPIRED' }, { nodeId: 'c.C', status: 'UNKNOWN' },
    ]);
    const labels = unavailableLabelsByModel(entries);
    assert.equal(labels.get('a.A'), 'Node is not live: registration expired');
    assert.equal(labels.get('c.C'), 'Node is not live: not registered');
    assert.equal(labels.get('live.L'), undefined);
});

test('the node-type index ignores everything but id and type, so a drag tick gives an equal index', () => {
    const before = [{ id: '1', position: { x: 0, y: 0 }, data: { nodeModel: 'a.A', title: 'One' } }, { id: '2', data: { nodeModel: 'c.C' } }];
    const dragged = [{ id: '1', position: { x: 90, y: 40 }, selected: true, data: { nodeModel: 'a.A', title: 'One' } }, before[1]];
    assert.equal(sameNodeModelIndex(nodeModelIndex(before), nodeModelIndex(dragged)), true);
    assert.deepEqual([...nodeModelIndex(before)], [['1', 'a.A'], ['2', 'c.C']]);
});

test('the node-type index changes when a node is added, removed or gets another type, and skips nodes without a type', () => {
    const base = nodeModelIndex([node('1', 'a.A'), node('2', 'c.C')]);
    assert.equal(sameNodeModelIndex(base, nodeModelIndex([node('1', 'a.A'), node('2', 'c.C'), node('3', 'd.D')])), false);
    assert.equal(sameNodeModelIndex(base, nodeModelIndex([node('1', 'a.A')])), false);
    assert.equal(sameNodeModelIndex(base, nodeModelIndex([node('1', 'a.A'), node('2', 'x.X')])), false);
    assert.equal(sameNodeModelIndex(base, nodeModelIndex([node('2', 'c.C'), node('9', 'a.A')])), false);
    assert.deepEqual([...nodeModelIndex([{ id: '1', data: null }, { id: '2' }, node('3', '')])], []);
});

test('the availability lookup answers by node id from the entries and the index', () => {
    const entries = buildAvailabilityWarning([node('1', 'a.A'), node('2', 'c.C'), node('3', 'live.L')], [
        { nodeId: 'a.A', status: 'EXPIRED' }, { nodeId: 'c.C', status: 'UNKNOWN' }, { nodeId: 'live.L', status: 'LIVE' },
    ]);
    const lookup = availabilityLabelLookup(entries, nodeModelIndex([node('1', 'a.A'), node('2', 'c.C'), node('3', 'live.L')]));
    assert.equal(lookup('1'), 'Node is not live: registration expired');
    assert.equal(lookup('2'), 'Node is not live: not registered');
    assert.equal(lookup('3'), undefined);
    assert.equal(lookup('missing-node'), undefined);
});

const entry = (nodeModel: string): UnavailableNodeEntry => ({ nodeModel, label: nodeModel, status: 'EXPIRED', reason: 'registration expired', count: 1 });

test('planCheck: empty model list resets, identical question in flight is skipped, otherwise starts', () => {
    assert.deepEqual(planCheck([], 'k'), { action: 'reset' });
    assert.deepEqual(planCheck(['a', 'b'], nodeModelsKey(['b', 'a'])), { action: 'skip' });
    assert.deepEqual(planCheck(['a'], nodeModelsKey(['b'])), { action: 'start', key: nodeModelsKey(['a']) });
    assert.deepEqual(planCheck(['a'], undefined), { action: 'start', key: nodeModelsKey(['a']) });
});

test('a good answer replaces the entries and clears a failure', () => {
    const state = { entries: [entry('a')], failed: true };
    const next = applyCheckOutcome(state, { ok: true, entries: [entry('b')] }, true);
    assert.deepEqual(next, { entries: [entry('b')], failed: false });
});

test('a failed re-check keeps the previous entries and sets the failure flag', () => {
    const state = { entries: [entry('a')], failed: false };
    const next = applyCheckOutcome(state, { ok: false }, true);
    assert.deepEqual(next, { entries: [entry('a')], failed: true });
    assert.equal(applyCheckOutcome(next, { ok: false }, true), next);
});

test('the failure flag is cleared by the next good answer even when the entries are the same', () => {
    const state = { entries: [entry('a')], failed: true };
    const next = applyCheckOutcome(state, { ok: true, entries: [entry('a')] }, true);
    assert.equal(next.failed, false);
    assert.equal(next.entries, state.entries);
});

test('an answer that is not the latest is ignored, success or failure', () => {
    const state = { entries: [entry('a')], failed: false };
    assert.equal(applyCheckOutcome(state, { ok: true, entries: [] }, false), state);
    assert.equal(applyCheckOutcome(state, { ok: false }, false), state);
});

test('an unchanged good answer returns the same state', () => {
    const state = { entries: [entry('a')], failed: false };
    assert.equal(applyCheckOutcome(state, { ok: true, entries: [entry('a')] }, true), state);
});

test('resetCheckState clears entries and failure, and keeps the object when already clear', () => {
    assert.deepEqual(resetCheckState({ entries: [entry('a')], failed: true }), { entries: [], failed: false });
    assert.equal(resetCheckState(INITIAL_CHECK_STATE), INITIAL_CHECK_STATE);
});

test('the run note appears only when a node is not registered', () => {
    assert.equal(availabilityRunNote([entry('a')]), undefined);
    assert.match(availabilityRunNote([{ ...entry('b'), status: 'UNKNOWN', reason: 'not registered' }])!, /refused until it is registered again/);
});
