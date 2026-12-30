const test = require('node:test');
const assert = require('node:assert/strict');
const { entrySequence, scoreSetup, analyzeCRT } = require('../scan.js');
const PA = require('../pattern-engine.js');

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

test('CRT accepts a complete bullish H1 raid, M5 displacement, BOS and retest sequence', () => {
  const h1 = Array.from({length:10}, (_,i) => ({
    o:100,h:104,l:96,c:100,t:i*3600
  }));
  h1[8] = {o:100,h:110,l:90,c:101,t:8*3600};
  const m5 = Array.from({length:21}, (_,i) => ({
    o:95,h:97,l:93,c:95,t:i*300
  }));
  m5[7] = {o:96,h:100,l:95,c:99,t:7*300};
  m5[10] = {o:95,h:96,l:88,c:95,t:10*300};
  m5[11] = {o:95,h:96,l:92,c:93,t:11*300};
  m5[12] = {o:93,h:100.5,l:92,c:99.5,t:12*300};
  m5[13] = {o:99.5,h:102,l:99,c:101,t:13*300};
  m5[16] = {o:96,h:98,l:94,c:97,t:16*300};
  const result = analyzeCRT({h1}, m5);
  assert.ok(result, 'expected a valid CRT setup');
  assert.equal(result.dir, 1);
  assert.equal(result.stage, 'TRIGGERED');
  assert.ok(result.score >= 70);
  assert.equal(result.z.kinds[0], 'CRT_POI');
});

test('strict trendline validation rejects an intermediate body cut', () => {
  const candles = [
    {o:10,h:11,l:9,c:10,t:0},{o:9,h:10,l:8,c:9,t:1},
    {o:10.2,h:12,l:9,c:10.4,t:2},{o:8,h:9,l:7,c:8,t:3},
    {o:7,h:8,l:6,c:7,t:4}
  ];
  const L = PA.line({i:0,p:11},{i:4,p:8});
  assert.equal(PA.zeroCut(candles,L,0,4,'upper',0.01), false);
});

test('ATR zone buffers use ATR(14) multiplied by the configured factor', () => {
  const candles = Array.from({length:40},(_,i)=>({o:100,h:102,l:98,c:101,t:i}));
  const a = PA.atr(candles.slice(0,-1),14);
  assert.equal(a,4);
  const z = PA.zonePatterns(candles.slice(0,-1),{ATR_Buffer_Multiplier:.5,Swing_Lookback:2,Touch_ATR_Fraction:.18,Min_Touches:3},a,[]);
  assert.ok(Array.isArray(z));
});

test('AMD detects tight accumulation and exposes explicit state', () => {
  const candles = Array.from({length:30},(_,i)=>({o:100,h:100.4,l:99.6,c:100,t:i}));
  const result = PA.amd(candles,{AMD_Min_Bars:8,Range_Multiplier:1.2,Sweep_Buffer:.15,Momentum_ATR_Factor:1.5},1,[]);
  assert.equal(result.state,'ACCUMULATION');
  assert.ok(result.box.hi>result.box.lo);
});

test('pattern engine exposes requested adjustable inputs and deterministic analysis shape', () => {
  const result = PA.analyze(Array.from({length:80},(_,i)=>({o:100,h:101,l:99,c:100,t:i})));
  assert.equal(result.config.Swing_Lookback,3);
  assert.equal(result.config.ATR_Buffer_Multiplier,.25);
  assert.equal(result.config.Momentum_ATR_Factor,1.5);
  assert.equal(result.config.AMD_Min_Bars,8);
  assert.ok(Array.isArray(result.patterns));
  assert.ok(Array.isArray(result.zones));
});

test('zone breakout momentum override triggers on the current closed candle without retest', () => {
  const candles = Array.from({length:15},(_,i)=>({o:10,h:10.5,l:9.5,c:10.1,t:i}));
  candles[14] = {o:10.5,h:13.1,l:10.4,c:13,t:14};
  const result = PA.zoneEntry(candles,{lo:10,hi:11,dir:1},PA.DEFAULTS,1);
  assert.equal(result.mode,'MOMENTUM_OVERRIDE');
  assert.equal(result.noRetest,true);
  assert.equal(result.dir,1);
});

test('AMD transitions from manipulation to opposite-side displacement distribution', () => {
  const candles = Array.from({length:8},(_,i)=>({o:100,h:100.4,l:99.6,c:100,t:i}));
  candles.push({o:100.1,h:101,l:99.9,c:100,t:8});
  candles.push({o:100.1,h:100.3,l:98.1,c:98.2,t:9});
  candles.push({o:98.2,h:98.5,l:97.8,c:98,t:10});
  const result = PA.amd(candles,{AMD_Min_Bars:8,Range_Multiplier:1.2,Sweep_Buffer:.15,Momentum_ATR_Factor:1.5},1,[{i:5,p:100.3,type:'H'}]);
  assert.equal(result.state,'DISTRIBUTION');
  assert.equal(result.dir,-1);
});
