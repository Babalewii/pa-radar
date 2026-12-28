// cTrader Open API data layer (JSON over WebSocket). Keys come from environment variables.
const E=process.env;
const URL=E.CTRADER_WS_URL||"wss://demo.ctraderapi.com:5036";
const PERIOD={M1:1,M5:5,M15:7,H1:9,H4:10,D1:12,W1:13};
const SEC={M1:60,M5:300,M15:900,H1:3600,H4:14400,D1:86400,W1:604800};
// longest time range cTrader allows in one history request (ms)
const SPAN={M1:3024e5,M5:3024e5,M15:21168e6,H1:21168e6,H4:316224e5,D1:316224e5,W1:158112e6};
const SYNTH=/\b(volatility|boom|crash|step|jump|range break|dex|drift switch|trek|hybrid|vol over|skew|exponential|bear market|bull market)\b/i;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ids={};let n=0,gate=Promise.resolve();

function send(ws,payloadType,payload){return new Promise((res,rej)=>{const id=String(++n);
const t=setTimeout(()=>{delete ws.pending[id];rej(new Error("timeout"))},15000);
ws.pending[id]={res,rej,t};ws.send(JSON.stringify({clientMsgId:id,payloadType,payload}));});}

function open(){return new Promise((res,rej)=>{const ws=new WebSocket(URL);ws.pending={};
const t=setTimeout(()=>rej(new Error("timeout")),15000);
ws.onopen=()=>{clearTimeout(t);res(ws)};ws.onerror=()=>{clearTimeout(t);rej(new Error("ws error"))};
ws.onmessage=e=>{const m=JSON.parse(e.data),p=ws.pending[m.clientMsgId];if(!p)return;clearTimeout(p.t);delete ws.pending[m.clientMsgId];
if(m.payloadType===2142||m.payloadType===50)p.rej(new Error(m.payload.description||m.payload.errorCode));else p.res(m.payload);};
ws.onclose=()=>{clearInterval(ws.beat);Object.values(ws.pending).forEach(p=>{clearTimeout(p.t);p.rej(new Error("closed"))});};});}

const account=()=>Number(E.CTRADER_ACCOUNT_ID);
function validateConfig(){
 const required=["CTRADER_CLIENT_ID","CTRADER_CLIENT_SECRET","CTRADER_ACCESS_TOKEN","CTRADER_ACCOUNT_ID"];
 const missing=required.filter(k=>!E[k]||!String(E[k]).trim());
 if(missing.length)throw new Error("Missing required cTrader environment variables: "+missing.join(", "));
 if(!Number.isSafeInteger(account())||account()<=0)throw new Error("CTRADER_ACCOUNT_ID must be a positive integer.");
}
async function connect(){validateConfig();const ws=await open();
await send(ws,2100,{clientId:E.CTRADER_CLIENT_ID,clientSecret:E.CTRADER_CLIENT_SECRET});
await send(ws,2102,{ctidTraderAccountId:account(),accessToken:E.CTRADER_ACCESS_TOKEN});
ws.beat=setInterval(()=>ws.send(JSON.stringify({payloadType:51,payload:{}})),10000);return ws;}

// history requests are spaced out to stay under cTrader's limit of 5 per second
async function bars(ws,sym,tf,from,count){const turn=gate.then(()=>sleep(220));gate=turn;await turn;
if(!ids[sym])throw new Error("symbol not on cTrader");
const r=await send(ws,2137,{ctidTraderAccountId:account(),symbolId:ids[sym],period:PERIOD[tf],fromTimestamp:from,toTimestamp:Math.min(Date.now(),from+SPAN[tf]),count});
const px=x=>Math.round(x)/1e5;
return (r.trendbar||[]).map(b=>{const low=+b.low;return{o:px(low+ +(b.deltaOpen||0)),h:px(low+ +(b.deltaHigh||0)),l:px(low),c:px(low+ +(b.deltaClose||0)),t:b.utcTimestampInMinutes*60};}).sort((a,b)=>a.t-b.t);}

async function getC(ws,sym,tf,cnt){const c=await bars(ws,sym,tf,Date.now()-Math.min(SPAN[tf],cnt*SEC[tf]*1500),5000);
if(!c.length)throw new Error("no data");
const last=c[c.length-1];
// the scanner drops the newest candle as "still forming", so make sure there is one
if(last.t+SEC[tf]<=Date.now()/1000)c.push({o:last.c,h:last.c,l:last.c,c:last.c,t:last.t+SEC[tf]});
return c.slice(-cnt);}

const getSince=(ws,sym,from)=>bars(ws,sym,"M1",from*1000,5000);

const norm=s=>s.toLowerCase().replace(/volatility/g,"vol").replace(/index/g,"").replace(/\s+/g," ").trim();
// Fill WATCH with every synthetic index; keep the old Deriv keys so results.json history still matches.
async function discover(ws,WATCH,OPEN,cat){const old={};for(const k in WATCH)old[norm(WATCH[k][0])]=k;
const list=(await send(ws,2114,{ctidTraderAccountId:account()})).symbol||[];
const found=list.filter(s=>s.enabled!==false&&SYNTH.test(s.symbolName));
if(!found.length)throw new Error("no synthetic symbols found");
for(const k in WATCH)delete WATCH[k];
for(const s of found){const name=s.symbolName,key=old[norm(name)]||name;ids[key]=s.symbolId;OPEN[key]=true;
WATCH[key]=[name,/^volatility/i.test(name)?cat.V:/boom|crash/i.test(name)?cat.BC:/step|jump/i.test(name)?cat.SJ:cat.SY];}
console.log("synthetics:",found.map(s=>s.symbolName).join(", "));}

module.exports={connect,getC,getSince,discover};
