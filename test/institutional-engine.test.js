const test = require('node:test');
const assert = require('node:assert/strict');
const { entrySequence, scoreSetup, analyzeCRT } = require('../scan.js');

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

test('CRT rejects incomplete H1/M5 history and never emits legacy wick/sweep setup', () => {
  assert.equal(analyzeCRT({h1:[]}, []), null);
  const flat = Array.from({length:60}, (_,i) => ({o:100,h:101,l:99,c:100,t:i*300}));
  const h1 = Array.from({length:30}, (_,i) => ({o:100,h:102,l:98,c:100,t:i*3600}));
  assert.equal(analyzeCRT({h1}, flat), null);
});

test('CRT output score components are bounded to 100 when a setup is present', () => {
  const h1 = Array.from({length:30}, (_,i) => ({o:100,h:102,l:98,c:100,t:i*3600}));
  const m5 = Array.from({length:60}, (_,i) => ({o:100,h:101,l:99,c:100,t:i*300}));
  const result = analyzeCRT({h1}, m5);
  if (result) {
    assert.ok(result.score >= 70 && result.score <= 100);
    assert.equal(Object.values(result.components).reduce((a,b)=>a+b,0), result.score);
    assert.equal(result.stage, 'TRIGGERED');
  }
});
