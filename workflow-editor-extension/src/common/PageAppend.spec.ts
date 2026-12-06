import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendPage } from './PageAppend';

const run = (id: string) => ({ id });

test('the clicked "Load more" row is replaced by the next page, in order', () => {
    const shown = [run('r1'), run('r2'), run('load-more:g:1')];
    const next = [run('r3'), run('r4'), run('load-more:g:2')];
    assert.deepEqual(appendPage(shown, 'load-more:g:1', next).map(n => n.id), ['r1', 'r2', 'r3', 'r4', 'load-more:g:2']);
});

test('the last page leaves no "Load more" row', () => {
    const shown = [run('r1'), run('load-more:g:1')];
    assert.deepEqual(appendPage(shown, 'load-more:g:1', [run('r2')]).map(n => n.id), ['r1', 'r2']);
});

test('a node that is already shown is not added a second time', () => {
    const shown = [run('r1'), run('r2'), run('load-more:g:1')];
    assert.deepEqual(appendPage(shown, 'load-more:g:1', [run('r2'), run('r3'), run('r3')]).map(n => n.id), ['r1', 'r2', 'r3']);
});

test('an empty next page (for example a failed request) just removes the clicked row', () => {
    assert.deepEqual(appendPage([run('r1'), run('load-more:g:1')], 'load-more:g:1', []).map(n => n.id), ['r1']);
});

test('the input arrays are not changed', () => {
    const shown = [run('r1'), run('load-more:g:1')];
    appendPage(shown, 'load-more:g:1', [run('r2')]);
    assert.equal(shown.length, 2);
});
