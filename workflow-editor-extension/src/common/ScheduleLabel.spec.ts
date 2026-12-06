import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidScheduleLabel, sanitizeScheduleLabel } from './ScheduleLabel';

test('a generated default label stays as it is', () => {
    assert.equal(sanitizeScheduleLabel('GreenOtter37'), 'GreenOtter37');
    assert.equal(isValidScheduleLabel('GreenOtter37'), true);
});

test('separators and punctuation are dropped', () => {
    assert.equal(sanitizeScheduleLabel('a-b/c d.e'), 'abcde');
    assert.equal(isValidScheduleLabel('a-b/c d.e'), true);
});

test('a label with no letter or digit left is invalid', () => {
    assert.equal(sanitizeScheduleLabel('///'), '');
    assert.equal(isValidScheduleLabel('///'), false);
    assert.equal(isValidScheduleLabel(''), false);
    assert.equal(isValidScheduleLabel('   '), false);
});

test('non-ASCII letters are dropped', () => {
    assert.equal(sanitizeScheduleLabel('Grün_Öl7'), 'Grnl7');
    assert.equal(isValidScheduleLabel('äöü'), false);
});
