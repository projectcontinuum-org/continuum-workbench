import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nodeDocsOpenParams, nodeDocsWidgetParams, nodeIdOfDocsUri } from './NodeDocsOpen';
import { nodeDocsTitleLabel } from './NodeDocsTitle';

const NODE_ID = 'com.example.nodes.TextNormalizerNodeModel';

test('the node id is the URI authority', () => {
    assert.equal(nodeIdOfDocsUri(NODE_ID, ''), NODE_ID);
});

test('the node id falls back to the path without its leading slash when the authority is empty', () => {
    assert.equal(nodeIdOfDocsUri('', `/${NODE_ID}`), NODE_ID);
});

test('a documentation panel opens as a preview unless told otherwise', () => {
    assert.equal(nodeDocsWidgetParams({ authority: NODE_ID, path: '' }).preview, true);
    assert.equal(nodeDocsWidgetParams({ authority: NODE_ID, path: '' }, { preview: false }).preview, false);
});

test('the display name the tree passes reaches the widget parameters', () => {
    const params = nodeDocsWidgetParams({ authority: NODE_ID, path: '' }, nodeDocsOpenParams('Text Normalizer'));

    assert.deepEqual(params, { nodeId: NODE_ID, displayName: 'Text Normalizer', preview: true });
});

test('from the tree to the tab: the title is the tree node name, not a piece of the id', () => {
    const params = nodeDocsWidgetParams({ authority: NODE_ID, path: '' }, nodeDocsOpenParams('Text Normalizer'));

    assert.equal(nodeDocsTitleLabel(params.nodeId, params.displayName), 'Docs: Text Normalizer');
});

test('without a display name the whole node id is shown', () => {
    const params = nodeDocsWidgetParams({ authority: NODE_ID, path: '' });

    assert.equal(nodeDocsTitleLabel(params.nodeId, params.displayName), `Docs: ${NODE_ID}`);
});
