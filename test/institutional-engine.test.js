const test = require('node:test');
const assert = require('node:assert/strict');
const { entrySequence, scoreSetup } = require('../scan.js');

test('entrySequence rejects missing/invalid POIs and insufficient candle history', () => {
  assert.equal(entrySequence([], 1, {lo:1,hi:2}), null);
  assert.equal(entrySequence(Array(30).fill({o:1,h:2,l:0,c:1,t:1}), 1, null), null);
  assert.equal(entrySequence(Array(30).fill({o:1,h:2,l:0,c:1,t:1}), 1, {lo:2,hi:1}), null);
});

test('scoreSetup returns a bounded, componentized score', () => {
  const candles = Array.from({length:40}, (_,i) => ({o:100+i*.1,h:101+i*.1,l:99+i*.1,c:100.5+i*.1,t:i}));
  const zone = {lo:102,hi:103,kinds:['OB','FVG'],fresh:true};
  const structure = {S:[],evs:[{dir:1}]};
  const result = scoreSetup(candles,1,zone,{tr:1},true,structure,false,2.5);
  assert.ok(result.score >= 0 && result.score <= 100);
  assert.equal(Object.values(result.components).reduce((a,b)=>a+b,0),result.score);
  assert.equal(result.components.entry,0);
});
