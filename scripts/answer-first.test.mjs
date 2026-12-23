import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flagWords, noFinalStop, isIso} from './lib/answer-first.mjs';

test('noFinalStop removes trailing punctuations and whitespaces',()=>{
    assert.equal(noFinalStop(' Free. '), 'Free');
    assert.equal(noFinalStop('a;:, '), 'a');
    assert.equal(noFinalStop(null),'');
    assert.equal(noFinalStop('e.g. x...'), 'e.g. x');
    assert.equal(noFinalStop('Wait…'), 'Wait…');
})

test('isIso checks YYYY-MM-DD date format',()=>{
    assert.equal(isIso('2026-12-05'),true);
    assert.equal(isIso('2026-12-5'),false);
    assert.equal(isIso(''),false);

    assert.equal(isIso(null),false);
    assert.equal(isIso('2026-12-05T00:00z'),false);
    assert.equal(isIso(20261205),false);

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