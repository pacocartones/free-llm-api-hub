import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flagWords, noFinalStop} from './lib/answer-first.mjs';

test('noFinalStop removes trailing punctuations and whitespaces',()=>{
    assert.equal(noFinalStop(' Free. '), 'Free');
    assert.equal(noFinalStop('a;:, '), 'a');
    assert.equal(noFinalStop(null),'');
    assert.equal(noFinalStop('e.g. x...'), 'e.g. x');
    assert.equal(noFinalStop('Wait…'), 'Wait…');
})

test('flagWords() returns recorded wording or not stated',()=>{
    assert.equal(flagWords('trains_on_prompts', true), 'yes');
    assert.equal(flagWords('trains_on_prompts', false), 'no');
    assert.equal(flagWords('multi_account_forbidden', 'conditional'), 'conditional');
    assert.equal(flagWords('trains_on_prompts', null), 'not stated');
    assert.equal(flagWords('trains_on_prompts', undefined), 'not stated');
    assert.equal(flagWords('unknown_field', true), 'not stated');
    assert.equal(flagWords('trains_on_prompts', 'maybe'), 'not stated');
});