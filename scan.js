// Synthetic PA Radar - server scanner.
// Runs once per call: node scan.js   (GitHub Actions calls it every 10 minutes)
// Signals use the same engine as the web app. Needs env vars TG_TOKEN and TG_CHAT.
const fs=require("fs");
if(typeof WebSocket==="undefined")global.WebSocket=require("ws");
let createCanvas=null;try{createCanvas=require("@napi-rs/canvas").createCanvas;}catch(e){}

const V="Volatility",BC="Boom/Crash",SJ="Step/Jump",SY="Other Synth",FX="Forex",MET="Metals",EN="Energy",IDX="Indices",CRY="Crypto";
const CATORD=[V,BC,SJ,SY,FX,MET,EN,IDX,CRY];
const ENDPOINTS=["wss://api.derivws.com/trading/v1/options/ws/public","wss://ws.derivws.com/websockets/v3?app_id=1089"];
const DELAY=150,PAUSE=5000,TIMEOUT=15000,SLOW=3e5;
const WATCH={R_10:["Volatility 10",V],R_25:["Volatility 25",V],R_50:["Volatility 50",V],R_75:["Volatility 75",V],R_100:["Volatility 100",V],
"1HZ10V":["Vol 10 (1s)",V],"1HZ25V":["Vol 25 (1s)",V],"1HZ50V":["Vol 50 (1s)",V],"1HZ75V":["Vol 75 (1s)",V],"1HZ100V":["Vol 100 (1s)",V],
BOOM300N:["Boom 300",BC],BOOM500:["Boom 500",BC],BOOM1000:["Boom 1000",BC],CRASH300N:["Crash 300",BC],CRASH500:["Crash 500",BC],CRASH1000:["Crash 1000",BC],
stpRNG:["Step Index",SJ],JD10:["Jump 10",SJ],JD25:["Jump 25",SJ],JD50:["Jump 50",SJ],JD75:["Jump 75",SJ],JD100:["Jump 100",SJ]};
const REAL={frxEURUSD:["EUR/USD",FX],frxGBPUSD:["GBP/USD",FX],frxUSDJPY:["USD/JPY",FX],frxAUDUSD:["AUD/USD",FX],frxUSDCAD:["USD/CAD",FX],frxUSDCHF:["USD/CHF",FX],frxNZDUSD:["NZD/USD",FX],
frxXAUUSD:["Gold XAU/USD",MET],frxBROUSD:["Brent Oil",EN],frxWTIUSD:["WTI Crude",EN],OTC_NDX:["Nasdaq 100",IDX],OTC_DJI:["US 30",IDX],OTC_SPC:["S&P 500",IDX],cryBTCUSD:["BTC/USD",CRY]};
Object.assign(WATCH,REAL);
const OPEN={};let lastDisc=0;
const G={W1:604800,D1:86400,H4:14400,H1:3600,M15:900,M5:300,M1:60},N={W1:30,D1:20,H4:100,H1:180,M15:400,M5:120,M1:120};

// ===== ENGINE (closed candles only; c={o,h,l,c,t}) =====
function swings(c,k){const S=[];for(let i=k;i<c.length-k;i++){let H=1,L=1;for(let j=i-k;j<=i+k;j++){if(j===i)continue;if(c[j].h>=c[i].h)H=0;if(c[j].l<=c[i].l)L=0;}
if(H)S.push({i,p:c[i].h,t:"H"});if(L)S.push({i,p:c[i].l,t:"L"});}return S;}
function structure(c,k){const S=swings(c,k),evs=[];let tr=0,sh=null,sl=null,si=0;
for(let i=0;i<c.length;i++){while(si<S.length&&S[si].i+k<=i){const s=S[si++];if(s.t==="H")sh=s;else sl=s;}
if(sh&&c[i].c>sh.p){evs.push({type:tr===-1?"CHOCH":"BOS",dir:1,i,lvl:sh.p});tr=1;sh=null;}
else if(sl&&c[i].c<sl.p){evs.push({type:tr===1?"CHOCH":"BOS",dir:-1,i,lvl:sl.p});tr=-1;sl=null;}}
return{tr,evs,S};}
const ar=c=>{const x=c.slice(-50);return x.reduce((s,q)=>s+q.h-q.l,0)/x.length;};
function zonesOf(c,st,levels=[]){const Z=[],a=ar(c),n=c.length;
const push=(dir,lo,hi,kind,s0)=>{if(hi-lo>4*a||hi<=lo)return;let t=0;
for(let j=Math.max(0,s0);j<n;j++){if(dir===1?c[j].c<lo:c[j].c>hi)return;if(c[j].l<=hi&&c[j].h>=lo)t++;}
Z.push({dir,lo,hi,kinds:[].concat(kind),fresh:t===0});};
st.evs.slice(-8).forEach(e=>{for(let j=e.i-1;j>=Math.max(0,e.i-20);j--){if(e.dir===1?c[j].c<c[j].o:c[j].c>c[j].o){push(e.dir,c[j].l,c[j].h,"OB",e.i+1);break;}}});
for(let i=2;i<n-1;i++){const d=c[i],r=d.h-d.l;if(r>1.6*a&&Math.abs(d.c-d.o)>.6*r){const dir=d.c>d.o?1:-1;let lo=1e18,hi=-1e18,k=0;
for(let j=i-1;j>=Math.max(0,i-3);j--){const q=c[j];if(q.h-q.l>a)break;lo=Math.min(lo,q.l);hi=Math.max(hi,q.h);k++;}
if(k)push(dir,lo,hi,dir===1?"DEMAND":"SUPPLY",i+1);}}
for(let i=2;i<n;i++){const left=c[i-2],right=c[i];if(right.l>left.h)push(1,left.h,right.l,"FVG",i+1);if(right.h<left.l)push(-1,right.h,left.l,"FVG",i+1);}
st.evs.slice(-6).forEach(e=>{const b=a*.4;if(e.dir===-1)push(-1,e.lvl,e.lvl+b,"SBR",e.i+1);else push(1,e.lvl-b,e.lvl,"RBS",e.i+1);});
const sw=st.S.slice(-18),tol=Math.max(a*.12,1e-10);
for(let i=0;i<sw.length;i++)for(let j=i+1;j<sw.length;j++){if(sw[j].i-sw[i].i<3)continue;
if(sw[i].t==="L"&&sw[j].t==="L"&&Math.abs(sw[i].p-sw[j].p)<=tol)push(1,Math.min(sw[i].p,sw[j].p)-tol*.35,Math.max(sw[i].p,sw[j].p)+tol*.35,"SSL",sw[j].i+1);
if(sw[i].t==="H"&&sw[j].t==="H"&&Math.abs(sw[i].p-sw[j].p)<=tol)push(-1,Math.min(sw[i].p,sw[j].p)-tol*.35,Math.max(sw[i].p,sw[j].p)+tol*.35,"BSL",sw[j].i+1);}
levels.forEach(v=>{if(v&&Number.isFinite(v.p)){const w=Math.max(a*.08,Math.abs(v.p)*1e-8);push(v.dir,v.p-w,v.p+w,v.kind,Math.max(0,n-2));}});
const S4=st.S.slice(-4),T=S4.map(x=>x.t).join("");
if(T==="HLHL"&&S4[2].p>S4[0].p&&S4[3].p<S4[1].p)push(-1,S4[0].p-a*.3,S4[0].p+a*.3,"QM",S4[3].i+1);
if(T==="LHLH"&&S4[2].p<S4[0].p&&S4[3].p>S4[1].p)push(1,S4[0].p-a*.3,S4[0].p+a*.3,"QM",S4[3].i+1);
[1,-1].forEach(dir=>{const T=dir===1?"L":"H",O=dir===1?"H":"L",swp=st.S.filter(x=>x.t===T).slice(-6);
for(let q=1;q<swp.length;q++){const A=swp[q-1],X=swp[q],swept=dir===1?X.p<A.p:X.p>A.p,opp=st.S.filter(x=>x.t===O&&x.i>A.i&&x.i<X.i);if(!opp.length)continue;
const P=opp[opp.length-1];let m=-1;for(let j=X.i+1;j<n;j++){if(dir===1?c[j].c>P.p:c[j].c<P.p){m=j;break;}}
if(m<0||n-m>80)continue;let bd=0;for(let j=X.i;j<=m;j++)bd=Math.max(bd,Math.abs(c[j].c-c[j].o));if(bd<1.2*a)continue;
let b=-1;for(let j=P.i;j>=Math.max(0,P.i-5);j--){if(dir===1?c[j].c>c[j].o:c[j].c<c[j].o){b=j;break;}}if(b<0)continue;
const bl=c[b].l,bh=c[b].h;let done=false;
if(swept){for(let j=X.i+1;j<m&&j+1<n&&!done;j++){const lo=dir===1?c[j-1].h:c[j+1].h,hi=dir===1?c[j+1].l:c[j-1].l;
if(hi>lo){const zl=Math.max(bl,lo),zh=Math.min(bh,hi);if(zl<zh){push(dir,zl,zh,["BRK","UNI"],m+1);done=true;}}}}
if(!done)push(dir,bl,bh,swept?"BRK":"MIT",m+1);}});
const M=[];Z.forEach(z=>{const m=M.find(x=>x.dir===z.dir&&x.lo<=z.hi&&z.lo<=x.hi);
if(m){m.lo=Math.min(m.lo,z.lo);m.hi=Math.max(m.hi,z.hi);z.kinds.forEach(k=>{if(!m.kinds.includes(k))m.kinds.push(k);});m.fresh=m.fresh&&z.fresh;}else M.push(z);});
return M;}
function h4Info(c){const x=c.slice(0,-1),st=structure(x,2),L=x[x.length-1],P=x[x.length-2],d=L.c>L.o?1:-1,r=L.h-L.l;let state;
if(Math.abs(L.c-L.o)<.25*r)state="INDECISION";else if(d===st.tr)state="CONTINUATION";else state=(d===1?L.c>P.h:L.c<P.l)?"REVERSAL":"PULLBACK";
return{tr:st.tr,state};}
function pdInfo(c){const S=swings(c.slice(0,-1),3);let H=null,L=null;for(const s of S){if(s.t==="H")H=s;else L=s;}
if(!H||!L||H.p<=L.p)return null;return{hi:H.p,lo:L.p,eq:(H.p+L.p)/2};}
function pat(c,d){const k=c[c.length-1],p=c[c.length-2],b=Math.abs(k.c-k.o),r=k.h-k.l,u=k.h-Math.max(k.o,k.c),l=Math.min(k.o,k.c)-k.l;if(!r)return 0;
if(d===1)return((l>=2.5*b&&u<=.15*r)||(p.c<p.o&&k.c>k.o&&b>.5*r&&k.o<=p.c&&k.c>=p.o))?1:0;
return((u>=2.5*b&&l<=.15*r)||(p.c>p.o&&k.c<k.o&&b>.5*r&&k.o>=p.c&&k.c<=p.o))?1:0;}
function analyze(s,m15){const h4=h4Info(s.h4),h1st=structure(s.h1.slice(0,-1),2),pd=pdInfo(s.h1),c=m15.slice(0,-1);
if(!pd||!h4.tr||!h1st.tr||c.length<30)return null;
const s15=structure(c,3),m15dir=s15.tr;if(!(h4.tr===h1st.tr&&m15dir===h4.tr))return null;
const p=c[c.length-1].c,Z=zonesOf(c,s15,poiLevels(s)),a=ar(c),R=pd.hi-pd.lo,dir=h4.tr;
const fib=dir===1?[pd.hi-.786*R,pd.hi-.5*R]:[pd.lo+.5*R,pd.lo+.786*R];
const pdOK=dir===1?p<pd.eq:p>pd.eq;let best=null;
for(const z of Z){if(z.dir!==dir)continue;const inz=p>=z.lo&&p<=z.hi,dist=inz?0:Math.min(Math.abs(p-z.lo),Math.abs(p-z.hi));
if(!inz&&(dist>1.5*a||(dir===1?p<z.lo:p>z.hi)))continue;
const sc=2+(pdOK?2:0)+(z.kinds.length-1)+(z.fresh?1:0)+(z.hi>=fib[0]&&z.lo<=fib[1]?2:0)+pat(c,dir)+(h4.state==="CONTINUATION"?1:0)+2;
if(!best||sc>best.sc||(sc===best.sc&&dist<best.dist))best={z,sc,dist,inz};}
if(!best)return null;
const z=best.z,h=z.hi-z.lo,sl=dir===1?z.lo-.15*h-.1*a:z.hi+.15*h+.1*a,risk=Math.abs(p-sl);
let t1=dir===1?pd.hi+.272*R:pd.lo-.272*R,t2=dir===1?pd.hi+.618*R:pd.lo-.618*R;
if((t1-p)*dir<risk)t1=p+dir*1.5*risk;if((t2-p)*dir<=(t1-p)*dir)t2=p+dir*2.5*risk;
const last=s15.evs[s15.evs.length-1],rev=z.kinds.includes("QM")||h4.state==="REVERSAL"||!!(last&&last.type==="CHOCH"&&c.length-last.i<20);
return{dir,z,sc:best.sc,stage:best.inz&&pdOK?"ARMED":"WATCHING",entry:p,sl,t1,t2,rev,h4,pdOK,h1dir:h1st.tr,m15dir,poiScore:Math.min(100,Math.round(best.sc/14*100))};}
function poiLevels(s){const out=[],d=s.d1&&s.d1.length>1?s.d1[s.d1.length-2]:null,w=s.w1&&s.w1.length>1?s.w1[s.w1.length-2]:null;
if(d)out.push({p:d.l,dir:1,kind:"PDL"},{p:d.h,dir:-1,kind:"PDH"});
if(w)out.push({p:w.l,dir:1,kind:"PWL"},{p:w.h,dir:-1,kind:"PWH"});return out;}
// ===== DAILY CANDLE + 15M ENGINE =====
// Levels come from closed D1 candles (00:00 UTC). Setups come from closed M15 candles of the current UTC day.
// Bearish setups reuse the bullish logic on a price-inverted copy of the candles (no duplicated code).
const D0=()=>Math.floor(Date.now()/864e5)*86400;
function dayLevels(d1,day0){const cl=d1.filter(k=>k.t<day0);if(cl.length<2)return null;
const Y=cl[cl.length-1],Y2=cl[cl.length-2],td=d1.find(k=>k.t===day0);let bias="NEUTRAL",why="No clear daily signal",inside=false;
const swL=Y.l<Y2.l&&Y.c>Y2.l,swH=Y.h>Y2.h&&Y.c<Y2.h;
if(Y.h<=Y2.h&&Y.l>=Y2.l){inside=true;why="Inside bar (mother = day before)";}
else if(swL&&!swH){bias="BULLISH";why="Swept prior low, rejected";}
else if(swH&&!swL){bias="BEARISH";why="Swept prior high, rejected";}
else if(Y.c>Y2.h){bias="BULLISH";why="Closed above prior high";}
else if(Y.c<Y2.l){bias="BEARISH";why="Closed below prior low";}
return{pdh:Y.h,pdl:Y.l,pdm:(Y.h+Y.l)/2,R:Y.h-Y.l,bias,why,inside,mother:inside?Y2:null,dopen:td?td.o:null};}
// TP1 = nearest of Daily Open / PDM that is >=1R away (else 1.5R). TP2 = opposite extreme (else 2.5R).
function tps(e,r,c1,t2){const k=c1.filter(x=>x[0]!=null&&x[0]-e>=r).sort((x,y)=>x[0]-y[0])[0]||[e+1.5*r,"1.5R"];
const t1=k[0];return[t1,k[1],t2!=null&&t2-t1>=.5*r?t2:e+Math.max(2.5*r,t1-e+r)];}
// Bullish-orientation scan: (1) PDL sweep + reclaim + BOS + pin/engulf, (2) daily wick fill continuation
function scanBull(c,i0,lv,withBias){const n=c.length,st=structure(c,2),a=ar(c),buf=.15*a,P=c[n-1].c,out=[];
const bos=st.evs.filter(e=>e.dir===1&&e.i>=i0);
const patFrom=f=>{for(let i=n-1;i>=f;i--)if(pat(c.slice(0,i+1),1))return i;return -1;};
const mk=(kind,f,lo)=>{const b=bos.filter(e=>e.i>f).pop(),pi=patFrom(f);if(!b||pi<0)return;
const ci=Math.max(b.i,pi);if(n-1-ci>6)return;const e=c[ci].c,sl=lo-buf,r=e-sl;if(r<=0||P<=sl)return;
const q=tps(e,r,[[lv.dopen,"DO"],[lv.pdm,"PDM"]],lv.pdh);
out.push({kind,entry:e,sl,tp1:q[0],tp1s:q[1],tp2:q[2],t:c[ci].t,ts:c[f].t});};
let f=-1,lo=1e18;for(let i=i0;i<n;i++)if(c[i].l<lv.pdl){if(f<0)f=i;lo=Math.min(lo,c[i].l);}
if(f>=0){if(P>lv.pdl)mk("SWEEP",f,lo);}
else if(withBias&&lv.dopen!=null){let d=i0,lw=1e18;for(let i=i0;i<n;i++)if(c[i].l<lw){lw=c[i].l;d=i;}
if(lw<lv.dopen&&lw<=lv.pdm)mk("WICK",d,lw);}
return out;}
function daily(d1,m15){const day0=D0(),lv=dayLevels(d1,day0);if(!lv)return null;
const f0=m15.find(k=>k.t>=day0);if(lv.dopen==null&&f0)lv.dopen=f0.o;
const c=m15.slice(0,-1),i0=c.findIndex(k=>k.t>=day0),res={lv,sigs:[]};if(i0<0||c.length<30)return res;
const buf=.15*ar(c),sigs=[];
scanBull(c,i0,lv,lv.bias==="BULLISH").forEach(x=>sigs.push({...x,dir:1}));
const mc=c.map(k=>({o:-k.o,h:-k.l,l:-k.h,c:-k.c,t:k.t})),ml={pdh:-lv.pdl,pdl:-lv.pdh,pdm:-lv.pdm,R:lv.R,dopen:lv.dopen==null?null:-lv.dopen};
scanBull(mc,i0,ml,lv.bias==="BEARISH").forEach(x=>sigs.push({...x,dir:-1,entry:-x.entry,sl:-x.sl,tp1:-x.tp1,tp2:-x.tp2}));
if(lv.inside){const M=lv.mother,mid=(M.h+M.l)/2,n=c.length,P=c[n-1].c;
for(let i=i0;i<n;i++){const k=c[i],d=k.c>M.h?1:k.c<M.l?-1:0;if(!d)continue;
if(n-1-i<=6&&(d===1?P>M.h:P<M.l)){const e=k.c,sl=mid-d*buf,r=(e-sl)*d;
if(r>0)sigs.push({kind:"INSIDE",dir:d,entry:e,sl,tp1:e+d*1.5*r,tp1s:"1.5R",tp2:e+d*Math.max(2.5*r,M.h-M.l),t:k.t,ts:k.t});}
break;}}
sigs.forEach(x=>{x.type=x.kind==="SWEEP"?(x.dir===1?"PDL Sweep + 15M Bullish BOS":"PDH Sweep + 15M Bearish BOS"):x.kind==="WICK"?"Daily Wick Fill + 15M "+(x.dir===1?"Bullish":"Bearish")+" BOS":"Inside Bar Breakout ("+(x.dir===1?"long":"short")+")";
x.rr1=Math.abs(x.tp1-x.entry)/Math.abs(x.entry-x.sl);x.rr2=Math.abs(x.tp2-x.entry)/Math.abs(x.entry-x.sl);});
res.sigs=sigs.sort((a,b)=>b.t-a.t);return res;}

// ===== DATA =====
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let rid=0;
function connect(url){return new Promise((res,rej)=>{const ws=new WebSocket(url);ws.pending={};
const t=setTimeout(()=>{try{ws.close()}catch(e){}rej(new Error("timeout"))},15000);
ws.onopen=()=>{clearTimeout(t);res(ws)};ws.onerror=()=>{clearTimeout(t);rej(new Error("ws error"))};
ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch(x){return}const p=ws.pending[m.req_id];if(p){clearTimeout(p.t);delete ws.pending[m.req_id];p.res(m);}};
ws.onclose=()=>Object.values(ws.pending).forEach(p=>{clearTimeout(p.t);p.rej(new Error("closed"))});});}
function request(ws,pl){return new Promise((res,rej)=>{const id=++rid,t=setTimeout(()=>{delete ws.pending[id];rej(new Error("timeout"))},TIMEOUT);
ws.pending[id]={res,rej,t};ws.send(JSON.stringify({...pl,req_id:id}));});}
async function getC(ws,sym,tf,cnt){const m=await request(ws,{ticks_history:sym,style:"candles",granularity:G[tf],count:cnt||N[tf],end:"latest"});
if(!m.candles)throw new Error((m.error&&m.error.message)||"no data");return m.candles.map(x=>({o:+x.open,h:+x.high,l:+x.low,c:+x.close,t:x.epoch}));}
async function trigger(ws,sym,dir){for(const tf of["M5","M1"]){await sleep(DELAY);const c=(await getC(ws,sym,tf)).slice(0,-1),st=structure(c,2),e=st.evs[st.evs.length-1];
if(e&&e.dir===dir&&c.length-1-e.i<=3)return{tf,type:e.type};}return null;}

// ===== SERVER GLUE (Telegram alerts, state, scan loop) =====
const TG_TOKEN=process.env.TG_TOKEN||"",TG_CHAT=process.env.TG_CHAT||"",DRY=!!process.env.DRY_RUN;
const STAGES=(process.env.ALERT_STAGES||"TRIGGERED").split(",").map(s=>s.trim().toUpperCase());
const TG_MAXAGE=3600,CONC=2,STATE_FILE=process.env.STATE_FILE||"state.json";
const fx=x=>x.toFixed(x>1000?2:x>100?3:4);
// Entry is a zone, not a point: nominal entry +/- ZONE x risk (default 0.25R each side).
const ZONE=+(process.env.ENTRY_ZONE||.25);
function ez(r){const k=ZONE*Math.abs(r.entry-r.sl);return{lo:r.entry-k,hi:r.entry+k};}
const utc=t=>new Date(t*1000).toISOString().slice(5,16).replace("T"," ")+" UTC";
const nm=s=>WATCH[s]?WATCH[s][0]:s;
let state={sent:{}};try{state=JSON.parse(fs.readFileSync(STATE_FILE,"utf8"));if(!state.sent)state.sent={};}catch(e){}
function saveState(){const cut=Date.now()-2592e5;Object.keys(state.sent).forEach(k=>{if(state.sent[k]<cut)delete state.sent[k];});fs.writeFileSync(STATE_FILE,JSON.stringify(state));}

// ===== OUTCOME TRACKING =====
// Every sent signal is saved to results.json. Each run, open signals are checked against M1 candles since entry.
// Model: half closes at TP1, stop then moves to entry (breakeven), the other half runs to TP2.
// Results are measured from the middle of the entry zone.
// If one candle touches both the stop and a target, the stop counts first (conservative).
const RES_FILE=process.env.RESULTS_FILE||"results.json",EXPIRE=48*3600;
let RS={sigs:{}};try{RS=JSON.parse(fs.readFileSync(RES_FILE,"utf8"));if(!RS.sigs)RS.sigs={};}catch(e){}
function saveRes(){fs.writeFileSync(RES_FILE,JSON.stringify(RS,null,1));}
function record(x){RS.sigs[x.key]={key:x.key,sym:x.sym,name:x.r.name,dir:x.r.dir,kind:x.r.kind||"SCAN",type:x.r.type,entry:x.r.entry,elo:ez(x.r).lo,ehi:ez(x.r).hi,sl:x.r.sl,tp1:x.r.tp1,tp2:x.r.tp2,from:x.from,sent:Math.floor(Date.now()/1000),status:"OPEN"};}
function judge(s,cs,now){const d=s.dir,rk=Math.abs(s.entry-s.sl),rr1=Math.abs(s.tp1-s.entry)/rk,rr2=Math.abs(s.tp2-s.entry)/rk;
const up=(k,p)=>d===1?k.h>=p:k.l<=p,dn=(k,p)=>d===1?k.l<=p:k.h>=p;let t1=0;
for(const k of cs){if(k.t<s.from)continue;
if(!t1){if(dn(k,s.sl))return{status:"LOSS",r:-1,closed:k.t};
if(up(k,s.tp1)){t1=k.t;if(up(k,s.tp2))return{status:"WIN",r:.5*rr1+.5*rr2,tp1At:t1,closed:k.t};}}
else{if(dn(k,s.entry))return{status:"BE",r:.5*rr1,tp1At:t1,closed:k.t};if(up(k,s.tp2))return{status:"WIN",r:.5*rr1+.5*rr2,tp1At:t1,closed:k.t};}}
if(now-s.from>EXPIRE)return t1?{status:"TP1",r:.5*rr1,tp1At:t1,closed:Math.floor(now)}:{status:"EXPIRED",r:0,closed:Math.floor(now)};
return{status:"OPEN",tp1At:t1||undefined};}
async function getSince(ws,sym,from){const m=await request(ws,{ticks_history:sym,style:"candles",granularity:60,start:from,end:"latest",count:5000});
if(!m.candles)throw new Error((m.error&&m.error.message)||"no data");return m.candles.map(x=>({o:+x.open,h:+x.high,l:+x.low,c:+x.close,t:x.epoch}));}
async function trackOpen(ws){const done=[];
for(const s of Object.values(RS.sigs).filter(q=>q.status==="OPEN")){try{await sleep(DELAY);const j=judge(s,await getSince(ws,s.sym,s.from),Date.now()/1000);
Object.assign(s,j);if(j.status!=="OPEN")done.push(s);}catch(e){if(e.message==="closed"||e.message==="timeout")break;console.log("track skip",s.sym,e.message);}}
console.log("tracking:",Object.values(RS.sigs).filter(q=>q.status==="OPEN").length,"open,",done.length,"closed this run");return done;}
const fr=n=>(n>=0?"+":"")+n.toFixed(2)+"R";
function outcomeLine(s){const t="<b>"+s.name+" "+(s.dir===1?"LONG":"SHORT")+"</b>";
return s.status==="WIN"?"✅ "+t+" hit TP2 ("+fr(s.r)+")":s.status==="BE"?"⚖️ "+t+" hit TP1, then returned to entry ("+fr(s.r)+")":
s.status==="TP1"?"🟡 "+t+" hit TP1, expired before TP2 ("+fr(s.r)+")":s.status==="LOSS"?"❌ "+t+" stopped out (-1.00R)":"⏱ "+t+" expired without hitting TP1 or SL (0R)";}
function summary(){const C=Object.values(RS.sigs).filter(s=>s.status!=="OPEN"&&s.status!=="EXPIRED");if(!C.length)return null;
const agg=L=>{const w=L.filter(s=>s.status!=="LOSS").length,R=L.reduce((a,s)=>a+s.r,0);return{n:L.length,wr:w/L.length*100,R,avg:R/L.length};};
const fmt=(k,a)=>k+": "+a.n+" trades, "+a.wr.toFixed(0)+"% hit TP1, "+fr(a.R)+" total, "+fr(a.avg)+" avg";
const by={};C.forEach(s=>(by[s.kind]=by[s.kind]||[]).push(s));
return"📊 <b>Track record</b>\n"+fmt("All",agg(C))+"\n"+Object.keys(by).sort().map(k=>fmt(k,agg(by[k]))).join("\n")+"\nStill open: "+Object.values(RS.sigs).filter(s=>s.status==="OPEN").length;}
async function report(done){for(const s of done){await tgSend(outcomeLine(s),null);await sleep(1500);}
const sm=summary(),day=Math.floor(Date.now()/864e5);if(sm)console.log(sm.replace(/<[^>]+>/g,""));
if(sm&&RS.sumDay!==day){if(await tgSend(sm,null))RS.sumDay=day;}}

function catOf(a){if(a.market!=="synthetic_index")return null;const sm=a.submarket;
if(sm==="random_index")return V;if(sm==="crash_boom")return BC;if(sm==="step_index"||sm==="jump_index")return SJ;return SY;}
async function discover(ws){try{const m=await request(ws,{active_symbols:"brief",product_type:"basic"}),L=m.active_symbols;if(!L||!L.length)return;const seen={};
L.forEach(a=>{if(REAL[a.symbol])OPEN[a.symbol]=!!a.exchange_is_open&&!a.is_trading_suspended;const cat=catOf(a);if(!cat)return;seen[a.symbol]=1;WATCH[a.symbol]=[WATCH[a.symbol]?WATCH[a.symbol][0]:(a.display_name||a.symbol),cat];OPEN[a.symbol]=!!a.exchange_is_open&&!a.is_trading_suspended;});
Object.keys(WATCH).forEach(k=>{if(!seen[k]&&!REAL[k]){delete WATCH[k];delete OPEN[k];}});}catch(e){if(e.message==="closed")throw e;}}

function chartPNG(c,o){if(!createCanvas)return null;
const W=1000,H=600,L=10,R=100,T=64,B=20,pw=W-L-R,ph=H-T-B,cv=createCanvas(W,H);const g=cv.getContext("2d");
const cs=c.slice(-80),n=cs.length;let hi=-1e18,lo=1e18;
cs.forEach(k=>{hi=Math.max(hi,k.h);lo=Math.min(lo,k.l);});[o.entry,o.sl,o.tp1,o.tp2].forEach(p=>{hi=Math.max(hi,p);lo=Math.min(lo,p);});
const pd=(hi-lo)*.06||1;hi+=pd;lo-=pd;
const y=p=>T+(hi-p)/(hi-lo)*ph,slot=pw*.68/n,x=i=>L+slot*(i+.5),bw=Math.max(2,slot*.62);
g.fillStyle="#0b1220";g.fillRect(0,0,W,H);g.textBaseline="middle";
for(let i=0;i<=5;i++){const p=lo+(hi-lo)*i/5,yy=y(p);g.strokeStyle="#1e293b";g.lineWidth=1;g.beginPath();g.moveTo(L,yy);g.lineTo(W-R,yy);g.stroke();
g.fillStyle="#64748b";g.font="13px sans-serif";g.textAlign="left";g.fillText(fx(p),W-R+8,yy);}
if(o.zone){g.fillStyle=o.zone.dir===1?"rgba(16,185,129,.12)":"rgba(244,63,94,.12)";g.fillRect(L,y(o.zone.hi),W-R-L,Math.max(2,y(o.zone.lo)-y(o.zone.hi)));}
(o.lines||[]).forEach(v=>{if(v.p<lo||v.p>hi)return;g.strokeStyle=v.c;g.lineWidth=1;g.setLineDash([4,4]);g.beginPath();g.moveTo(L,y(v.p));g.lineTo(W-R,y(v.p));g.stroke();g.setLineDash([]);
g.fillStyle=v.c;g.font="12px sans-serif";g.textAlign="left";g.fillText(v.l,L+6,y(v.p)-8);});
cs.forEach((k,i)=>{const col=k.c>=k.o?"#10b981":"#f43f5e",xx=x(i);g.strokeStyle=col;g.fillStyle=col;g.lineWidth=1;g.beginPath();g.moveTo(xx,y(k.h));g.lineTo(xx,y(k.l));g.stroke();
const a1=y(Math.max(k.o,k.c)),a2=y(Math.min(k.o,k.c));g.fillRect(xx-bw/2,a1,bw,Math.max(1,a2-a1));});
let ei=cs.findIndex(k=>k.t===o.t);if(ei<0)ei=n-1;
const x0=x(ei),x1=W-R,ye=y(o.entry),d=o.dir;
g.fillStyle="rgba(244,63,94,.25)";g.fillRect(x0,Math.min(ye,y(o.sl)),x1-x0,Math.abs(y(o.sl)-ye));
g.fillStyle="rgba(16,185,129,.25)";g.fillRect(x0,Math.min(ye,y(o.tp2)),x1-x0,Math.abs(y(o.tp2)-ye));
const ln=(p,col,dash)=>{g.strokeStyle=col;g.lineWidth=1.5;g.setLineDash(dash?[6,4]:[]);g.beginPath();g.moveTo(x0,y(p));g.lineTo(x1,y(p));g.stroke();g.setLineDash([]);};
const ZZ=ez(o);g.fillStyle="rgba(148,163,184,.30)";g.fillRect(x0,y(ZZ.hi),x1-x0,y(ZZ.lo)-y(ZZ.hi));
ln(o.entry,"#f1f5f9",1);ln(o.sl,"#f43f5e");ln(o.tp1,"#34d399",1);ln(o.tp2,"#10b981");
const rr=p=>(Math.abs(p-o.entry)/Math.abs(o.entry-o.sl)).toFixed(1);
g.font="bold 14px sans-serif";g.textAlign="left";
g.fillStyle="#d1fae5";g.fillText("TP2  "+rr(o.tp2)+"R",x0+8,y(o.tp2)+(d===1?14:-14));
g.fillText("TP1  "+rr(o.tp1)+"R",x0+8,y(o.tp1)+(d===1?-12:12));
g.fillStyle="#fecdd3";g.fillText("SL  -1R",x0+8,y(o.sl)+(d===1?-12:12));
g.fillStyle="#e2e8f0";g.fillText("ENTRY ZONE",x0+8,y(d===1?ZZ.lo:ZZ.hi)+(d===1?14:-14));
const pill=(p,col)=>{const yy=y(p);g.fillStyle=col;g.fillRect(W-R+2,yy-11,R-4,22);g.fillStyle="#fff";g.font="bold 13px sans-serif";g.textAlign="left";g.fillText(fx(p),W-R+8,yy);};
pill(o.sl,"#e11d48");pill(o.tp2,"#059669");pill(o.tp1,"#10b981");pill(ZZ.hi,"#475569");pill(ZZ.lo,"#475569");
g.textAlign="left";g.font="bold 24px sans-serif";g.fillStyle=d===1?"#34d399":"#fb7185";g.fillText((d===1?"LONG  ":"SHORT  ")+o.name,L+8,26);
g.font="14px sans-serif";g.fillStyle="#94a3b8";g.fillText(o.sub||"",L+8,50);
g.font="12px sans-serif";g.fillStyle="#475569";g.fillText("Synthetic PA Radar",L+8,H-10);
return cv.toBuffer("image/png");}
function tgCaption(r){const d=r.dir===1,z=ez(r),w=d?z.hi:z.lo,rk=Math.abs(w-r.sl),w1=Math.abs(r.tp1-w)/rk,w2=Math.abs(r.tp2-w)/rk;
return(d?"🟢 <b>LONG":"🔴 <b>SHORT")+" · "+r.name+"</b>\n"+r.type+"\n\nEntry zone: <code>"+fx(z.lo)+" – "+fx(z.hi)+"</code>\nSL: <code>"+fx(r.sl)+"</code>\nTP1: <code>"+fx(r.tp1)+"</code>"+(r.tp1s?" ("+r.tp1s+")":"")+"\nTP2: <code>"+fx(r.tp2)+"</code>\nR:R "+r.rr1.toFixed(1)+" / "+r.rr2.toFixed(1)+" (worst fill "+w1.toFixed(1)+" / "+w2.toFixed(1)+")\nSkip if price is already past <code>"+fx(w)+"</code>"+(r.extra?"\n"+r.extra:"")+"\n🕒 "+r.when;}

async function tgApi(method,f,retry=1){try{const r=await fetch("https://api.telegram.org/bot"+TG_TOKEN+"/"+method,{method:"POST",body:f});
if(r.ok)return true;const t=await r.text();console.log(method,"failed",r.status,t.slice(0,200));
if(r.status===429&&retry>0){let w=5;try{w=JSON.parse(t).parameters.retry_after||5;}catch(e){}await sleep((w+1)*1000);return tgApi(method,f,retry-1);}
return false;}catch(e){console.log(method,"error",e.message);return false;}}
async function tgSend(text,png){const f=new FormData();f.append("chat_id",TG_CHAT);f.append("parse_mode","HTML");
if(png){f.append("caption",text);f.append("photo",new Blob([png],{type:"image/png"}),"setup.png");if(await tgApi("sendPhoto",f))return true;f.delete("caption");f.delete("photo");}
f.append("text",text);return tgApi("sendMessage",f);}

function collectDaily(sym,dd,m,out){const now=Date.now()/1000;
dd.sigs.forEach(x=>{if(now-(x.t+900)>TG_MAXAGE)return;
out.push({key:"D|"+sym+"|"+x.kind+"|"+x.dir+"|"+x.t,sym,from:x.t+900,m,r:{...x,name:nm(sym),sub:"M15 · "+x.type+" · "+utc(x.t+900),when:utc(x.t+900),extra:"Daily bias: "+dd.lv.bias,
lines:[{p:dd.lv.pdh,l:"PDH",c:"#f59e0b"},{p:dd.lv.pdl,l:"PDL",c:"#38bdf8"}]}});});}
function collectScan(sym,a,m,out){if(!STAGES.includes(a.stage))return;const rk=Math.abs(a.entry-a.sl);
out.push({key:"S|"+sym+"|"+a.dir+"|"+a.z.lo.toPrecision(7)+"|"+a.z.hi.toPrecision(7)+"|"+a.stage,sym,from:m[m.length-1].t,m,r:{kind:"SCAN",dir:a.dir,name:a.name,entry:a.entry,sl:a.sl,tp1:a.t1,tp2:a.t2,tp1s:"",t:m[m.length-1].t,
rr1:Math.abs(a.t1-a.entry)/rk,rr2:Math.abs(a.t2-a.entry)/rk,type:"Scanner · "+a.stage+" · "+a.z.kinds.join(" + ")+" ("+(a.rev?"reversal":"continuation")+")",
sub:"M15 zone "+fx(a.z.lo)+" - "+fx(a.z.hi)+" · "+a.time,
extra:(a.tg?"Trigger: "+a.tg.tf+" "+a.tg.type:"Armed, waiting for M1/M5 trigger")+" · POI "+a.poiScore+"/100",when:a.time,zone:{lo:a.z.lo,hi:a.z.hi,dir:a.dir}}});}

async function scanSymbol(ws,sym,out){const s={};
s.h4=await getC(ws,sym,"H4");await sleep(DELAY);s.h1=await getC(ws,sym,"H1");await sleep(DELAY);
try{s.d1=await getC(ws,sym,"D1");}catch(e){if(e.message==="closed"||e.message==="timeout")throw e;}await sleep(DELAY);
try{s.w1=await getC(ws,sym,"W1");}catch(e){if(e.message==="closed"||e.message==="timeout")throw e;}await sleep(DELAY);
const m=await getC(ws,sym,"M15");await sleep(DELAY);
let a=null;try{a=analyze(s,m);}catch(e){}
let dd=null;try{dd=s.d1?daily(s.d1,m):null;}catch(e){}
if(dd)collectDaily(sym,dd,m,out);
if(a){if(a.stage==="ARMED"){const tg=await trigger(ws,sym,a.dir);if(tg){a.stage="TRIGGERED";a.tg=tg;a.sc+=3;}}
a.name=nm(sym);a.time=new Date().toISOString().slice(11,16)+" UTC";collectScan(sym,a,m,out);}}

async function scanAll(ws){const out=[];await discover(ws);
const syms=Object.keys(WATCH).filter(s=>OPEN[s]!==false);let i=0,fatal=null,ok=0;
async function worker(){while(!fatal){const sym=syms[i++];if(!sym)return;
try{await scanSymbol(ws,sym,out);ok++;}catch(e){if(e.message==="closed"||e.message==="timeout"){fatal=e;return;}console.log("skip",sym,e.message);}}}
await Promise.all(Array.from({length:CONC},worker));
console.log("scanned",ok,"of",syms.length,"symbols,",out.length,"candidate alerts"+(fatal?" (stopped early: "+fatal.message+")":""));
return out;}

async function sendAll(out){const todo=out.filter(x=>!state.sent[x.key]&&!RS.sigs[x.key]).sort((a,b)=>a.r.t-b.r.t);
console.log("new alerts:",todo.length);let n=0;
for(const x of todo){let png=null;try{png=chartPNG(x.m,x.r);}catch(e){console.log("chart failed:",e.message);}
if(DRY){console.log("---\n"+tgCaption(x.r).replace(/<[^>]+>/g,"")+"\n(chart: "+(png?png.length+" bytes":"none")+")");
if(png&&process.env.OUT_DIR)fs.writeFileSync(process.env.OUT_DIR+"/alert-"+(++n)+".png",png);continue;}
if(await tgSend(tgCaption(x.r),png)){state.sent[x.key]=Date.now();record(x);}
await sleep(1500);}}

async function main(){
if(process.env.TEST_ALERT){if(!TG_TOKEN||!TG_CHAT){console.log("Set the TG_TOKEN and TG_CHAT secrets first.");process.exit(1);}
const ok=await tgSend("✅ <b>Synthetic PA Radar</b> server scanner is connected.",null);console.log(ok?"Test message sent.":"Test message failed.");process.exit(ok?0:1);}
if(!DRY&&(!TG_TOKEN||!TG_CHAT)){console.log("Missing TG_TOKEN or TG_CHAT secret.");process.exit(1);}
let ws=null;
for(let a=0;a<ENDPOINTS.length*2&&!ws;a++){try{ws=await connect(ENDPOINTS[a%ENDPOINTS.length]);}catch(e){console.log("connect failed:",e.message);await sleep(2000);}}
if(!ws){console.log("Could not connect to Deriv.");process.exit(1);}
let out=[];try{out=await scanAll(ws);}catch(e){console.log("scan error:",e.message);}
let done=[];try{done=await trackOpen(ws);}catch(e){console.log("track error:",e.message);}
try{ws.close();}catch(e){}
await sendAll(out);
if(!DRY)await report(done);
if(!DRY){saveState();saveRes();}
process.exit(0);}

if(require.main===module){setTimeout(()=>{console.log("Run timed out.");process.exit(1);},7*60*1000).unref();
main().catch(e=>{console.log("fatal:",e.message);process.exit(1);});}
module.exports={judge,summary,RS,scanAll,sendAll,chartPNG,tgCaption,setCanvas:f=>{createCanvas=f;},WATCH,OPEN,state};
