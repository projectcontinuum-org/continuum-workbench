import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nodeDocsTitleLabel } from './NodeDocsTitle';

const NODE_ID = 'com.example.nodes.TextNormalizerNodeModel';

test('the docs title shows the display name from the node registry', () => {
    assert.equal(nodeDocsTitleLabel(NODE_ID, 'Text Normalizer'), 'Docs: Text Normalizer');
});

test('the display name is trimmed', () => {
    assert.equal(nodeDocsTitleLabel(NODE_ID, '  Text Normalizer '), 'Docs: Text Normalizer');
});

test('a missing display name falls back to the full node id', () => {
    assert.equal(nodeDocsTitleLabel(NODE_ID), `Docs: ${NODE_ID}`);
    assert.equal(nodeDocsTitleLabel(NODE_ID, undefined), `Docs: ${NODE_ID}`);
});

test('a blank display name falls back to the full node id', () => {
    assert.equal(nodeDocsTitleLabel(NODE_ID, ''), `Docs: ${NODE_ID}`);
    assert.equal(nodeDocsTitleLabel(NODE_ID, '   '), `Docs: ${NODE_ID}`);
});

test('a node id containing dots is never cut', () => {
    assert.equal(nodeDocsTitleLabel('a.b.c.d'), 'Docs: a.b.c.d');
    assert.equal(nodeDocsTitleLabel('a.b.c.d', ''), 'Docs: a.b.c.d');
});
