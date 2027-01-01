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
const G={W1:604800,D1:86400,H4:14400,H1:3600,M15:900,M5:300,M1:60},N={W1:30,D1:30,H4:100,H1:300,M15:400,M5:200,M1:120};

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

function entrySequence(c,dir,z){
 if(!Array.isArray(c)||c.length<24||!z||!Number.isFinite(z.lo)||!Number.isFinite(z.hi)||z.hi<=z.lo)return null;
 const a=atr(c,14);if(!Number.isFinite(a)||a<=0)return null;
 const st=structure(c,2),cut=Math.max(0,c.length-24);
 const events=st.evs.filter(e=>e.dir===dir&&e.i>=cut&&e.i<c.length-2);
 for(let q=events.length-1;q>=0;q--){
  const e=events[q];let disp=-1;
  for(let i=e.i-1;i>=Math.max(cut,e.i-8);i--){
   const k=c[i],r=k.h-k.l,b=Math.abs(k.c-k.o);
   if(r>0&&b/r>=.60&&r>=1.20*a&&(k.c-k.o)*dir>0){disp=i;break;}
  }
  if(disp<0)continue;
  // Require a fresh retest after the structure break, within the last four closed candles.
  for(let i=e.i+1;i<c.length;i++){
   if(c.length-1-i>3)continue;
   const k=c[i],touch=k.l<=z.hi&&k.h>=z.lo;
   const mid=(z.lo+z.hi)/2;
   const rejection=dir===1?k.c>mid&&k.c>k.o:k.c<mid&&k.c<k.o;
   if(touch&&rejection&&((k.c-k.o)*dir)>0)
    return{type:e.type,displacementAt:c[disp].t,breakAt:c[e.i].t,retestAt:k.t,poi:{lo:z.lo,hi:z.hi}};
  }
 }
 return null;
}
function scoreSetup(c,dir,z,h4,pdOK,s15,entryOK,rr){
 const kinds=z.kinds||[];
 const swings=s15.S||[];
 let swept=false;
 const lows=swings.filter(x=>x.t==="L").slice(-8),highs=swings.filter(x=>x.t==="H").slice(-8);
 if(dir===1){for(let i=1;i<lows.length;i++){const p=lows[i-1],x=lows[i],k=c[x.i];if(k&&x.p<p.p&&k.c>p.p)swept=true;}}
 else{for(let i=1;i<highs.length;i++){const p=highs[i-1],x=highs[i],k=c[x.i];if(k&&x.p>p.p&&k.c<p.p)swept=true;}}
 const liq=(swept?12:0)+(kinds.some(k=>["BSL","SSL","PDH","PDL","PWH","PWL"].includes(k))?8:0);
 const ev=s15.evs.slice(-8).some(e=>e.dir===dir);
 const structureScore=ev?20:0;
 const poi=(z.fresh?8:3)+(kinds.some(k=>["OB","FVG","BRK","MIT","DEMAND","SUPPLY","RBS","SBR"].includes(k))?7:0);
 const av=atr(c,14);
 const displacement=c.slice(-12).some(k=>{const r=k.h-k.l;return r>0&&Math.abs(k.c-k.o)/r>=.60&&r>=1.20*av&&(k.c-k.o)*dir>0;})?10:0;
 const htf=(h4&&h4.tr===dir&&pdOK)?20:0;
 const entry=entryOK?10:0,risk=Number.isFinite(rr)&&rr>=2?5:0;
 const score=Math.min(100,htf+liq+structureScore+poi+displacement+entry+risk);
 return{score,components:{htf,liquidity:liq,structure:structureScore,poi,displacement,entry,risk}};
}
function analyze(s,m15){const h4=h4Info(s.h4),h1st=structure(s.h1.slice(0,-1),2),pd=pdInfo(s.h1),c=m15.slice(0,-1);
if(!pd||!h4.tr||!h1st.tr||c.length<30)return null;
const s15=structure(c,3),m15dir=s15.tr;if(!(h4.tr===h1st.tr&&m15dir===h4.tr))return null;
const p=c[c.length-1].c,Z=zonesOf(c,s15,poiLevels(s)),a=ar(c),R=pd.hi-pd.lo,dir=h4.tr;
const fib=dir===1?[pd.hi-.786*R,pd.hi-.5*R]:[pd.lo+.5*R,pd.lo+.786*R];
const pdOK=dir===1?p<pd.eq:p>pd.eq;let best=null;
for(const z of Z){if(z.dir!==dir)continue;const inz=p>=z.lo&&p<=z.hi,dist=inz?0:Math.min(Math.abs(p-z.lo),Math.abs(p-z.hi));
if(!inz&&(dist>1.5*a||(dir===1?p<z.lo:p>z.hi)))continue;
const sc=(z.kinds.length-1)+(z.fresh?1:0)+(z.hi>=fib[0]&&z.lo<=fib[1]?2:0)+pat(c,dir)+(h4.state==="CONTINUATION"?1:0);
if(!best||sc>best.sc||(sc===best.sc&&dist<best.dist))best={z,sc,dist,inz};}
if(!best)return null;
const z=best.z,h=z.hi-z.lo,sl=dir===1?z.lo-.15*h-.1*a:z.hi+.15*h+.1*a,risk=Math.abs(p-sl);
let t1=dir===1?pd.hi+.272*R:pd.lo-.272*R,t2=dir===1?pd.hi+.618*R:pd.lo-.618*R;
if((t1-p)*dir<risk)t1=p+dir*1.5*risk;if((t2-p)*dir<=(t1-p)*dir)t2=p+dir*2.5*risk;
const rr=Math.abs(t2-p)/risk,base=scoreSetup(c,dir,z,h4,pdOK,s15,false,rr);
const last=s15.evs[s15.evs.length-1],rev=z.kinds.includes("QM")||h4.state==="REVERSAL"||!!(last&&last.type==="CHOCH"&&c.length-last.i<20);
return{dir,z,sc:base.score,score:base.score,components:base.components,stage:best.inz&&pdOK?"ARMED":"WATCHING",entry:p,sl,t1,t2,rev,h4,pdOK,h1dir:h1st.tr,m15dir,poiScore:base.score};
}

function poiLevels(s){const out=[],d=s.d1&&s.d1.length>1?s.d1[s.d1.length-2]:null,w=s.w1&&s.w1.length>1?s.w1[s.w1.length-2]:null;
if(d)out.push({p:d.l,dir:1,kind:"PDL"},{p:d.h,dir:-1,kind:"PDH"});
if(w)out.push({p:w.l,dir:1,kind:"PWL"},{p:w.h,dir:-1,kind:"PWH"});return out;}
// ===== DAILY CANDLE + 15M ENGINE =====
// Levels come from closed D1 candles (00:00 UTC). Setups come from closed M15 candles of the current UTC day.
// Bearish setups reuse the bullish logic on a price-inverted copy of the candles (no duplicated code).
// ===== RULES: keep identical to index.html =====
const CFG={biasGate:1,slAtr:.5,minRR2:2,maxRiskAtr:6,expirySec:86400,cooldownSec:14400,sameDirLoss:1,autoOffN:6,autoOffR:-3,regMaxAge:1200,legacy:0,forming:0,pendingSec:14400,maxPerRun:10};
const atr=(c,n=14)=>{const x=c.slice(-n-1);let t=0;for(let i=1;i<x.length;i++){const q=x[i],p=x[i-1];t+=Math.max(q.h-q.l,Math.abs(q.h-p.c),Math.abs(q.l-p.c));}return t/((x.length-1)||1);};
const sessOf=t=>{const h=new Date(t*1000).getUTCHours();return h<4?"Asia / early manipulation":h<7?"Asia":h<10?"London":h<16?"New York":"Late";};
const D0=()=>Math.floor(Date.now()/864e5)*86400;
function dayLevels(d1,day0,cfg){cfg=cfg||CFG;const cl=d1.filter(k=>k.t<day0);if(cl.length<2)return null;
const Y=cl[cl.length-1],Y2=cl[cl.length-2],td=d1.find(k=>k.t===day0);let bias="NEUTRAL",why="No clear daily signal",inside=false;
const swL=Y.l<Y2.l&&Y.c>Y2.l,swH=Y.h>Y2.h&&Y.c<Y2.h;
if(Y.h<=Y2.h&&Y.l>=Y2.l){inside=true;why="Inside bar (mother = day before)";}
else if(swL&&!swH){bias="BULLISH";why="Swept prior low, rejected";}
else if(swH&&!swL){bias="BEARISH";why="Swept prior high, rejected";}
else if(Y.c>Y2.h){bias="BULLISH";why="Closed above prior high";}
else if(Y.c<Y2.l){bias="BEARISH";why="Closed below prior low";}
else if(!cfg.legacy){const S=swings(cl,1),H=S.filter(q=>q.t==="H").slice(-2),L=S.filter(q=>q.t==="L").slice(-2);
if(H.length===2&&L.length===2){if(H[1].p>H[0].p&&L[1].p>L[0].p){bias="BULLISH";why="HH/HL daily structure";}else if(H[1].p<H[0].p&&L[1].p<L[0].p){bias="BEARISH";why="LH/LL daily structure";}}}
return{pdh:Y.h,pdl:Y.l,pdm:(Y.h+Y.l)/2,R:Y.h-Y.l,bias,why,inside,mother:inside?Y2:null,dopen:td?td.o:null};}
// TP1 = nearest of Daily Open / PDM that is >=1R away (else 1.5R). TP2 = opposite extreme (else 2.5R).
function tps(e,r,c1,t2){const k=c1.filter(x=>x[0]!=null&&x[0]-e>=r).sort((x,y)=>x[0]-y[0])[0]||[e+1.5*r,"1.5R"];
const t1=k[0];return[t1,k[1],t2!=null&&t2-t1>=.5*r?t2:e+Math.max(2.5*r,t1-e+r)];}
// Bullish-orientation scan: (1) PDL sweep + reclaim + BOS + pin/engulf, (2) daily wick fill continuation
function scanBull(c,i0,lv,withBias,cfg){cfg=cfg||CFG;const n=c.length,st=structure(c,2),a=ar(c),P=c[n-1].c,out=[];
const bos=st.evs.filter(e=>e.dir===1&&e.i>=i0);
const patFrom=f=>{for(let i=n-1;i>=f;i--)if(pat(c.slice(0,i+1),1))return i;return -1;};
const mk=(kind,f,lo)=>{const b=bos.filter(e=>e.i>f).pop(),pi=patFrom(f);if(!b||pi<0)return;
const ci=Math.max(b.i,pi);if(n-1-ci>6)return;const av=atr(c.slice(0,ci+1)),e=c[ci].c,sl=lo-(cfg.legacy?.15*a:cfg.slAtr*av),r=e-sl;if(r<=0||P<=sl)return;
if(!cfg.legacy&&kind==="SWEEP"&&e<=lv.pdl)return;
const q=tps(e,r,[[lv.dopen,"DO"],[lv.pdm,"PDM"]],lv.pdh);
if(!cfg.legacy&&((q[2]-e)/r<cfg.minRR2||r>cfg.maxRiskAtr*av))return;
out.push({kind,entry:e,sl,tp1:q[0],tp1s:q[1],tp2:q[2],t:c[ci].t,ts:c[f].t});};
let f=-1,lo=1e18;for(let i=i0;i<n;i++)if(c[i].l<lv.pdl){if(f<0)f=i;lo=Math.min(lo,c[i].l);}
if(f>=0){if(P>lv.pdl&&(cfg.legacy||!cfg.biasGate||withBias))mk("SWEEP",f,lo);}
else if(withBias&&lv.dopen!=null){let d=i0,lw=1e18;for(let i=i0;i<n;i++)if(c[i].l<lw){lw=c[i].l;d=i;}
if(lw<lv.dopen&&lw<=lv.pdm)mk("WICK",d,lw);}
return out;}
// ===== CHART PATTERNS (breakout close of a 15M candle) + QM RETEST =====
function chartPatterns(c,cfg){const n=c.length,out=[];if(n<60)return out;
const a=atr(c),S=swings(c.slice(-160).map(k=>cfg.line?{h:k.c,l:k.c}:k),3).map(s=>({...s,i:s.i+Math.max(0,n-160)})),H=S.filter(s=>s.t==="H"),L=S.filter(s=>s.t==="L");
const pt=(i,p)=>[c[i].t,p];const add=(kind,d,i,stop,move,draw,lvl)=>{const pend=lvl!==undefined,e=pend?lvl:c[i].c,sl=stop-d*cfg.slAtr*a,r=(e-sl)*d;
if(r<=0||r>cfg.maxRiskAtr*a||move<1.2*r||(c[n-1].c-sl)*d<=0||(pend&&(e-c[n-1].c)*d<=0)||out.some(x=>x.dir===d))return;
out.push({kind,dir:d,entry:e,sl,tp1:e+d*r,tp1s:"1R",tp2:e+d*move,t:c[i].t,ts:c[i].t,draw,pending:pend});};
for(let i=n-1;i>=n-3;i--){
const cross=(f,d)=>(c[i].c-f(i))*d>0&&(c[i-1].c-f(i-1))*d<=0;
const h=H.filter(s=>s.i+3<=i).slice(-3),l=L.filter(s=>s.i+3<=i).slice(-3);if(h.length<2||l.length<2)continue;
for(const d of[1,-1]){const P=d===-1?h:l,O=d===-1?l:h,far=v=>d===-1?Math.max(...v):Math.min(...v),near=v=>d===-1?Math.min(...v):Math.max(...v);
const between=(x,y)=>O.filter(s=>s.i>x.i&&s.i<y.i).map(s=>s.p);
if(P.length===3){const[x,y,z]=P,m=between(x,z);
if(m.length&&(x.p-y.p)*d>.5*a&&(z.p-y.p)*d>.5*a&&Math.abs(x.p-z.p)<1.5*a){const nk=near(m);
if(cross(()=>nk,d))add(d===-1?"HEAD_SHOULDERS":"INV_HEAD_SHOULDERS",d,i,(z.p+nk)/2,Math.abs(y.p-nk),[[x,y,z].map(s=>pt(s.i,s.p)),[pt(x.i,nk),pt(i,nk)]]);}}
const[x,y]=P.slice(-2),m=between(x,y);
if(m.length&&y.i-x.i>=8&&Math.abs(x.p-y.p)<.5*a){const nk=near(m),top=far([x.p,y.p]);
if(Math.abs(top-nk)>2*a&&cross(()=>nk,d))add(d===-1?"DOUBLE_TOP":"DOUBLE_BOTTOM",d,i,(top+nk)/2,Math.abs(top-nk),[[pt(x.i,x.p),pt(y.i,y.p)],[pt(x.i,nk),pt(i,nk)]]);}}
const line=v=>{const x=v[0],y=v[v.length-1],m=(y.p-x.p)/(y.i-x.i);return{m,at:j=>x.p+m*(j-x.i),x};};
const U=line(h),D=line(l),s=Math.max(U.x.i,D.x.i),span=i-s,w0=U.at(s)-D.at(s),w1=U.at(i)-D.at(i);
if(span<12||w0<2*a||w1<=0)continue;
const dir=m=>Math.abs(m*span)<.8*a?0:Math.sign(m),u=dir(U.m),v=dir(D.m),narrow=w1<.7*w0,par=Math.abs(w1-w0)<.3*w0;
let name=null,only=0;
if(!u&&!v)name="RECTANGLE";else if(!u&&v===1&&narrow)name="ASC_TRIANGLE";else if(u===-1&&!v&&narrow)name="DESC_TRIANGLE";
else if(u===-1&&v===1&&narrow)name="SYM_TRIANGLE";else if(u===1&&v===1&&narrow){name="RISING_WEDGE";only=-1;}
else if(u===-1&&v===-1&&narrow){name="FALLING_WEDGE";only=1;}else if(u===1&&v===1&&par){name="RISING_CHANNEL";only=-1;}
else if(u===-1&&v===-1&&par){name="FALLING_CHANNEL";only=1;}
if(name)for(const d of[1,-1]){if(only&&d!==only)continue;const B=d===1?U:D;
if(cross(B.at,d))add(name,d,i,B.at(i)-d*w1/2,w0,[U,D].map(q=>[pt(q.x.i,q.x.p),pt(i,q.at(i))]));}}
// FORMING: pattern is detected but has not broken out yet. Entry is a stop order at the breakout level.
if(cfg.forming){const i=n-1,h=H.filter(s=>s.i+3<=i).slice(-3),l=L.filter(s=>s.i+3<=i).slice(-3);
if(h.length>=2&&l.length>=2){
const held=(f,d,from)=>{for(let j=from+1;j<=i;j++)if((c[j].c-f(j))*d>0)return false;return true;};
for(const d of[1,-1]){const P=d===-1?h:l,O=d===-1?l:h,far=v=>d===-1?Math.max(...v):Math.min(...v),near=v=>d===-1?Math.min(...v):Math.max(...v);
const between=(x,y)=>O.filter(s=>s.i>x.i&&s.i<y.i).map(s=>s.p);
if(P.length===3){const[x,y,z]=P,m=between(x,z);
if(m.length&&(x.p-y.p)*d>.5*a&&(z.p-y.p)*d>.5*a&&Math.abs(x.p-z.p)<1.5*a){const nk=near(m);
if(held(()=>nk,d,z.i))add(d===-1?"HEAD_SHOULDERS":"INV_HEAD_SHOULDERS",d,i,(z.p+nk)/2,Math.abs(y.p-nk),[[x,y,z].map(s=>pt(s.i,s.p)),[pt(x.i,nk),pt(i,nk)]],nk);}}
const[x,y]=P.slice(-2),m=between(x,y);
if(m.length&&y.i-x.i>=8&&Math.abs(x.p-y.p)<.5*a){const nk=near(m),top=far([x.p,y.p]);
if(Math.abs(top-nk)>2*a&&held(()=>nk,d,y.i))add(d===-1?"DOUBLE_TOP":"DOUBLE_BOTTOM",d,i,(top+nk)/2,Math.abs(top-nk),[[pt(x.i,x.p),pt(y.i,y.p)],[pt(x.i,nk),pt(i,nk)]],nk);}}
const line=v=>{const x=v[0],y=v[v.length-1],m=(y.p-x.p)/(y.i-x.i);return{m,at:j=>x.p+m*(j-x.i),x};};
const U=line(h),D=line(l),s=Math.max(U.x.i,D.x.i),span=i-s,w0=U.at(s)-D.at(s),w1=U.at(i)-D.at(i);
if(span>=12&&w0>=2*a&&w1>0&&c[i].c<=U.at(i)&&c[i].c>=D.at(i)){
const dir=m=>Math.abs(m*span)<.8*a?0:Math.sign(m),u=dir(U.m),v=dir(D.m),narrow=w1<.7*w0,par=Math.abs(w1-w0)<.3*w0;
let name=null,only=0;
if(!u&&!v)name="RECTANGLE";else if(!u&&v===1&&narrow){name="ASC_TRIANGLE";}else if(u===-1&&!v&&narrow)name="DESC_TRIANGLE";
else if(u===-1&&v===1&&narrow)name="SYM_TRIANGLE";else if(u===1&&v===1&&narrow){name="RISING_WEDGE";only=-1;}
else if(u===-1&&v===-1&&narrow){name="FALLING_WEDGE";only=1;}else if(u===1&&v===1&&par){name="RISING_CHANNEL";only=-1;}
else if(u===-1&&v===-1&&par){name="FALLING_CHANNEL";only=1;}
if(name)for(const d of[1,-1]){if(only&&d!==only)continue;const B=d===1?U:D;
add(name,d,i,B.at(i)-d*w1/2,w0,[U,D].map(q=>[pt(q.x.i,q.x.p),pt(i,q.at(i))]),B.at(i));}}}}
// QM: H, L, higher high, lower low, then first retest of H with a rejection candle (mirror for buys)
for(const d of[-1,1]){const T=d===-1?"H":"L",P=d===-1?H:L,O=d===-1?L:H;
for(let q=P.length-1;q>0;q--){const x=P[q-1],y=P[q];if((x.p-y.p)*d<=0)continue;
const o=O.filter(s=>s.i>x.i&&s.i<y.i).pop(),z=O.find(s=>s.i>y.i);if(!o||!z||(z.p-o.p)*d<=0||n-z.i>80)continue;
const i=n-1,touch=k=>(k-x.p)*d<=.25*a,k=d===-1?c[i].h:c[i].l;
if(!touch(k)||c.slice(z.i+1,i).some(q=>touch(d===-1?q.h:q.l))||(c[i].c-x.p)*d<=0||!pat(c,d))break;
add("QM_RETEST",d,i,k,Math.abs(c[i].c-z.p),[[x,o,y,z].map(s=>pt(s.i,s.p)),[pt(x.i,x.p),pt(i,x.p)]]);break;}}
return out;}
// Candles first, then the line (close) view verifies. Line-only finds need a confirming candle.
function viewPatterns(c,cfg){const A=chartPatterns(c,cfg),B=chartPatterns(c,{...cfg,line:1});
A.forEach(x=>x.view=B.some(y=>y.dir===x.dir)?"candles + line agree":"candles only");
B.forEach(y=>{if(!A.some(x=>x.dir===y.dir)&&pat(c.filter(k=>k.t<=y.t),y.dir))A.push({...y,view:"line view + candle confirmation"});});return A;}
function safePatterns(c,cfg){try{return viewPatterns(c,cfg);}catch(e){console.warn("pattern error",e.message);return[];}}
function daily(d1,m15,day0,cfg){cfg=cfg||CFG;day0=day0||D0();const lv=dayLevels(d1,day0,cfg);if(!lv)return null;
const f0=m15.find(k=>k.t>=day0);if(lv.dopen==null&&f0)lv.dopen=f0.o;
const c=m15.slice(0,-1),i0=c.findIndex(k=>k.t>=day0),res={lv,sigs:[]};if(i0<0||c.length<30)return res;
const buf=cfg.legacy?.15*ar(c):cfg.slAtr*atr(c),sigs=[];
scanBull(c,i0,lv,lv.bias==="BULLISH",cfg).forEach(x=>sigs.push({...x,dir:1}));
const mc=c.map(k=>({o:-k.o,h:-k.l,l:-k.h,c:-k.c,t:k.t})),ml={pdh:-lv.pdl,pdl:-lv.pdh,pdm:-lv.pdm,R:lv.R,dopen:lv.dopen==null?null:-lv.dopen};
scanBull(mc,i0,ml,lv.bias==="BEARISH",cfg).forEach(x=>sigs.push({...x,dir:-1,entry:-x.entry,sl:-x.sl,tp1:-x.tp1,tp2:-x.tp2}));
if(lv.inside){const M=lv.mother,mid=(M.h+M.l)/2,n=c.length,P=c[n-1].c;
for(let i=i0;i<n;i++){const k=c[i],d=k.c>M.h?1:k.c<M.l?-1:0;if(!d)continue;
if(n-1-i<=6&&(d===1?P>M.h:P<M.l)){const e=k.c,sl=mid-d*buf,r=(e-sl)*d;
if(r>0&&(cfg.legacy||r<=cfg.maxRiskAtr*atr(c)))sigs.push({kind:"INSIDE",dir:d,entry:e,sl,tp1:e+d*1.5*r,tp1s:"1.5R",tp2:e+d*Math.max(2.5*r,M.h-M.l),t:k.t,ts:k.t});}
break;}}
sigs.forEach(x=>{x.type=x.kind==="SWEEP"?(x.dir===1?"PDL Sweep + 15M Bullish BOS":"PDH Sweep + 15M Bearish BOS"):x.kind==="WICK"?"Daily Wick Fill + 15M "+(x.dir===1?"Bullish":"Bearish")+" BOS":"Inside Bar Breakout ("+(x.dir===1?"long":"short")+")";
x.rr1=Math.abs(x.tp1-x.entry)/Math.abs(x.entry-x.sl);x.rr2=Math.abs(x.tp2-x.entry)/Math.abs(x.entry-x.sl);x.sess=sessOf(x.t+900);});
if(!cfg.legacy)safePatterns(c,cfg).forEach(x=>{if(c.findIndex(k=>k.t===x.t)<i0||(cfg.biasGate&&lv.bias===(x.dir===1?"BEARISH":"BULLISH")))return;
x.type=x.kind.replace(/_/g," ")+" ("+(x.dir===1?"long":"short")+") · "+x.view;x.rr1=Math.abs(x.tp1-x.entry)/Math.abs(x.entry-x.sl);x.rr2=Math.abs(x.tp2-x.entry)/Math.abs(x.entry-x.sl);x.sess=sessOf(x.t+900);sigs.push(x);});
res.sigs=sigs.filter(x=>cfg.legacy||!["SWEEP","WICK","INSIDE"].includes(x.kind)).sort((a,b)=>b.t-a.t);return res;}

// ===== DATA =====
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let rid=0;
const E=require("./engine");
const CT=require("./ctrader");
const getC=(ws,sym,tf,cnt)=>CT.getC(ws,sym,tf,cnt||N[tf]);
async function trigger(ws,sym,dir,z,fetchCandles){const out={};for(const tf of["M5","M1"]){await sleep(DELAY);const c=(await getC(ws,sym,tf)).slice(0,-1);const q=entrySequence(c,dir,z);if(!q)return null;out[tf]=q;}return{type:"DISPLACEMENT → BOS/CHoCH → POI RETEST",m5:out.M5,m1:out.M1};}

// ===== SERVER GLUE (Telegram alerts, state, scan loop) =====
const TG_TOKEN=process.env.TG_TOKEN||"",TG_CHAT=process.env.TG_CHAT||"",DRY=!!process.env.DRY_RUN;
const STAGES=(process.env.ALERT_STAGES||"TRIGGERED").split(",").map(s=>s.trim().toUpperCase());
const CONC=2,STATE_FILE=process.env.STATE_FILE||"state.json";
const fx=x=>x.toFixed(x>1000?2:x>100?3:4);
// Entry is a zone, not a point: nominal entry +/- ZONE x risk (default 0.25R each side).
const ZONE=+(process.env.ENTRY_ZONE||.25);
function ez(r){const k=ZONE*Math.abs(r.entry-r.sl);return{lo:r.entry-k,hi:r.entry+k};}
const utc=t=>new Date(t*1000).toISOString().slice(5,16).replace("T"," ")+" UTC";
const nm=s=>WATCH[s]?WATCH[s][0]:s;
// A missing file is a first run. A damaged file stops the run so history is never overwritten.
function load(file,empty){if(!fs.existsSync(file))return empty;return JSON.parse(fs.readFileSync(file,"utf8"));}
function save(file,text){fs.writeFileSync(file+".tmp",text);fs.renameSync(file+".tmp",file);}
let state=load(STATE_FILE,{sent:{}});if(!state.sent)state.sent={};
function saveState(){const cut=Date.now()-2592e5;Object.keys(state.sent).forEach(k=>{if(state.sent[k]<cut)delete state.sent[k];});save(STATE_FILE,JSON.stringify(state));}

// ===== OUTCOME TRACKING =====
// Every sent signal is saved to results.json. Each run, open signals are checked against M1 candles since entry.
// Model: half closes at TP1, stop then moves to entry (breakeven), the other half runs to TP2.
// Results are measured from the middle of the entry zone.
// If one candle touches both the stop and a target, the stop counts first (conservative).
const RES_FILE=process.env.RESULTS_FILE||"results.json",EXPIRE=CFG.expirySec;
let RS=load(RES_FILE,{sigs:{}});if(!RS.sigs)RS.sigs={};
function saveRes(){save(RES_FILE,JSON.stringify(RS,null,1));}
function record(x){RS.sigs[x.key]={key:x.key,sym:x.sym,name:x.r.name,dir:x.r.dir,kind:x.r.kind||"SCAN",type:x.r.type,entry:x.r.entry,elo:ez(x.r).lo,ehi:ez(x.r).hi,sl:x.r.sl,tp1:x.r.tp1,tp2:x.r.tp2,from:x.from,sent:Math.floor(Date.now()/1000),status:"OPEN",pending:!!x.r.pending};}
function judge(s,cs,now){const d=s.dir,rk=Math.abs(s.entry-s.sl),rr1=Math.abs(s.tp1-s.entry)/rk,rr2=Math.abs(s.tp2-s.entry)/rk;
const up=(k,p)=>d===1?k.h>=p:k.l<=p,dn=(k,p)=>d===1?k.l<=p:k.h>=p;let t1=0;
let last=null,wait=!!s.pending;const off={status:"CANCELLED",r:0};for(const k of cs){if(k.t<s.from)continue;if(k.t>=s.from+EXPIRE)break;
if(wait){if(k.t>=s.from+CFG.pendingSec)return{...off,closed:k.t};if(up(k,s.entry))wait=false;else if(dn(k,s.sl))return{...off,closed:k.t};else continue;}
last=k;
if(!t1){if(dn(k,s.sl))return{status:"LOSS",r:-1,closed:k.t};
if(up(k,s.tp1)){t1=k.t;if(up(k,s.tp2))return{status:"WIN",r:.5*rr1+.5*rr2,tp1At:t1,closed:k.t};}}
else{if(dn(k,s.entry))return{status:"BE",r:.5*rr1,tp1At:t1,closed:k.t};if(up(k,s.tp2))return{status:"WIN",r:.5*rr1+.5*rr2,tp1At:t1,closed:k.t};}}
if(wait&&now-s.from>=CFG.pendingSec)return{...off,closed:s.from+CFG.pendingSec};
if(now-s.from>=EXPIRE&&last){const m=(last.c-s.entry)*d/rk;return{status:"EXPIRED",r:t1?.5*rr1+.5*m:m,tp1At:t1||undefined,closed:s.from+EXPIRE};}
return{status:"OPEN",tp1At:t1||undefined};}
const getSince=CT.getSince;
async function trackOpen(ws){const done=[];
for(const s of Object.values(RS.sigs).filter(q=>q.status==="OPEN")){try{await sleep(DELAY);const j=judge(s,await getSince(ws,s.sym,s.from),Date.now()/1000);
Object.assign(s,j);if(j.status!=="OPEN")done.push(s);}catch(e){if(e.message==="closed"||e.message==="timeout")break;console.log("track skip",s.sym,e.message);}}
console.log("tracking:",Object.values(RS.sigs).filter(q=>q.status==="OPEN").length,"open,",done.length,"closed this run");return done;}
const fr=n=>(n>=0?"+":"")+n.toFixed(2)+"R";
function outcomeLine(s){const t="<b>"+s.name+" "+(s.dir===1?"LONG":"SHORT")+"</b>";
return s.status==="CANCELLED"?"🚫 "+t+" "+s.type+": never triggered. Delete your pending order.":s.status==="WIN"?"✅ "+t+" hit TP2 ("+fr(s.r)+")":s.status==="BE"?"⚖️ "+t+" hit TP1, then returned to entry ("+fr(s.r)+")":
s.status==="TP1"?"🟡 "+t+" hit TP1, expired before TP2 ("+fr(s.r)+")":s.status==="LOSS"?"❌ "+t+" stopped out (-1.00R)":"⏱ "+t+" expired after 24h ("+fr(s.r)+")";}
function summary(){const C=Object.values(RS.sigs).filter(s=>s.status!=="OPEN"&&s.status!=="CANCELLED");if(!C.length)return null;
const agg=L=>{const w=L.filter(s=>s.tp1At||["WIN","BE","TP1"].includes(s.status)).length,R=L.reduce((a,s)=>a+s.r,0);return{n:L.length,wr:w/L.length*100,R,avg:R/L.length};};
const fmt=(k,a)=>k+": "+a.n+" trades, "+a.wr.toFixed(0)+"% hit TP1, "+fr(a.R)+" total, "+fr(a.avg)+" avg";
const by={};C.forEach(s=>(by[s.kind]=by[s.kind]||[]).push(s));
return"📊 <b>Track record (since 1 Jan 2027)</b>\n"+fmt("All",agg(C))+"\n"+Object.keys(by).sort().map(k=>fmt(k,agg(by[k]))).join("\n")+"\nStill open: "+Object.values(RS.sigs).filter(s=>s.status==="OPEN").length;}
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
const first=Math.min(Infinity,...(o.draw||[]).flat().map(q=>q[0])),back=c.filter(k=>k.t>=first).length;
const cs=c.slice(-Math.min(170,Math.max(80,back+10))),n=cs.length;let hi=-1e18,lo=1e18;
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
const ix=t=>cs.findIndex(k=>k.t===t);g.save();g.beginPath();g.rect(L,T,W-R-L,ph);g.clip();g.strokeStyle="#facc15";g.lineWidth=2;
(o.draw||[]).forEach(line=>{g.beginPath();let on=false;line.forEach(([t,p])=>{const i=ix(t);if(i<0)return;if(on)g.lineTo(x(i),y(p));else g.moveTo(x(i),y(p));on=true;});g.stroke();});g.restore();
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
function mapPNG(h1,r){if(!createCanvas)return null;
const W=1000,H=600,R=90,T=60,cv=createCanvas(W,H),g=cv.getContext("2d"),m=r.map,cs=h1.slice(-200),n=cs.length,pw=W-R-230;
const ps=[...cs.flatMap(k=>[k.h,k.l]),m.choch.lo,m.choch.hi,r.sl,r.tp2];let hi=Math.max(...ps),lo=Math.min(...ps);const p=(hi-lo)*.05;hi+=p;lo-=p;
const y=v=>T+(hi-v)/(hi-lo)*(H-T-20),x=i=>10+pw*(i+.5)/n,ix=t=>(t-cs[0].t)/3600,X=t=>{let i=cs.findIndex(k=>k.t>=t);return x(i<0?n-1:i);};
const text=(s,a,b,c)=>{g.fillStyle=c||"#e2e8f0";g.font="13px sans-serif";g.fillText(s,a,b);};
const path=(pts,c,dash)=>{g.strokeStyle=c;g.lineWidth=2;g.setLineDash(dash?[6,4]:[]);g.beginPath();pts.forEach(([a,b],i)=>i?g.lineTo(a,b):g.moveTo(a,b));g.stroke();g.setLineDash([]);};
g.fillStyle="#000";g.fillRect(0,0,W,H);g.textBaseline="middle";g.textAlign="left";
for(let i=0;i<=6;i++){const v=lo+(hi-lo)*i/6;text(fx(v),W-R+8,y(v),"#94a3b8");}
cs.forEach((k,i)=>{const c=k.c>=k.o?"#10b981":"#f43f5e";g.fillStyle=g.strokeStyle=c;g.lineWidth=1;g.beginPath();g.moveTo(x(i),y(k.h));g.lineTo(x(i),y(k.l));g.stroke();g.fillRect(x(i)-1.2,y(Math.max(k.o,k.c)),2.4,Math.max(1,Math.abs(y(k.o)-y(k.c))));});
const box=(z,c,label)=>{const a=Math.max(10,X(m.bos.t)-160);g.fillStyle=c;g.fillRect(a,y(z.hi),10+pw+30-a,Math.max(3,y(z.lo)-y(z.hi)));text(label+" ("+fx(z.lo)+" - "+fx(z.hi)+")",a,y(z.hi)-10);};
box(m.choch,"rgba(239,68,68,.45)",r.side<0?"Swing high / CHoCH":"Swing low / CHoCH");
box(m.zone,"rgba(245,158,11,.45)",r.side<0?"Broken support > resistance":"Broken resistance > support");
if(m.line){const L=m.line,start=Math.max(L.x.t,cs[0].t),at=t=>L.x.p+(L.y.p-L.x.p)*(t-L.x.t)/(L.y.t-L.x.t);
path([[X(start),y(at(start))],[X(L.end.t),y(L.end.p)]],"#fff");text("Trendline",X(start)+6,y(at(start))-10);}
text("BoS "+fx(m.bos.p),X(m.bos.t)-40,y(m.bos.p)+(r.side<0?30:-30),"#f87171");
const x0=x(n-1),z=y((m.zone.lo+m.zone.hi)/2),s=r.side,arrow=(pts,c,l)=>{path(pts,c,true);const e=pts[pts.length-1];g.fillStyle=c;g.beginPath();g.arc(e[0],e[1],5,0,7);g.fill();text(l,e[0]+8,e[1],c);};
arrow([[x0,z-s*25],[x0+30,z],[x0+55,z-s*18],[x0+80,y((s<0?r.scA:r.scA))]],s<0?"#f87171":"#34d399","A: retest"+(r.scenario==="A"?" (LIVE)":""));
arrow([[x0,z-s*25],[x0+25,z+s*20],[x0+50,z],[x0+80,y((m.choch.lo+m.choch.hi)/2)]],s<0?"#34d399":"#f87171","B: reclaim"+(r.scenario==="B"?" (LIVE)":""));
g.font="bold 22px sans-serif";g.fillStyle=r.dir===1?"#34d399":"#fb7185";g.fillText((r.dir===1?"BUY ":"SELL ")+r.name+" · H1 structure",10,22);
text("Entry "+fx(r.entry)+"  SL "+fx(r.sl)+"  TP1 "+fx(r.tp1)+"  TP2 "+fx(r.tp2),10,46);
return cv.toBuffer("image/png");}
function collectStructure(sym,h1,m,out){const now=Date.now()/1000,c=m.slice(0,-1);
for(const s of E.analyze(h1.slice(0,-1),c)){const q=s.sig;if(!q||now-(q.t+900)>CFG.regMaxAge)continue;const rk=Math.abs(q.entry-q.sl);
out.push({key:"H|"+sym+"|"+q.scenario+"|"+s.map.bos.t,sym,from:q.t+900,m,h1:h1.slice(0,-1),r:{...q,kind:"STRUCTURE",side:s.side,map:s.map,scA:q.scenario==="A"?q.tp1:s.map.zone.lo+s.map.zone.hi-s.map.choch.lo,name:nm(sym),tp1s:"1R",rr1:Math.abs(q.tp1-q.entry)/rk,rr2:Math.abs(q.tp2-q.entry)/rk,
type:"H1 structure · "+(q.scenario==="A"?"A: Retest & Rejection":"B: Reclaim"),when:utc(q.t+900)}});}}
function collect5m(sym,m5,bias,out){const now=Date.now()/1000,c=m5.slice(0,-1);if(c.length<60)return;
for(const x of safePatterns(c,CFG)){if(now-(x.t+300)>CFG.regMaxAge||bias===(x.dir===1?"BEARISH":"BULLISH"))continue;const rk=Math.abs(x.entry-x.sl);
out.push({key:"M5|"+sym+"|"+x.kind+"|"+x.dir+"|"+x.t,sym,from:x.t+300,m:m5,r:{...x,kind:"M5_"+x.kind,name:nm(sym),type:"5M early entry · "+x.kind.replace(/_/g," ")+" · "+x.view,
rr1:Math.abs(x.tp1-x.entry)/rk,rr2:Math.abs(x.tp2-x.entry)/rk,sub:"M5 · "+utc(x.t+300),when:utc(x.t+300)}});}}
// ===== CONTINUATION: H1 trend, 38-79% pullback, M15 break back in trend direction =====
function continuation(h1,m15){const st=structure(h1,3),d=st.tr;if(!d||m15.length<30)return null;
const f=d===1?h1:h1.map(k=>({t:k.t,o:-k.o,h:-k.l,l:-k.h,c:-k.c})),c=d===1?m15:m15.map(k=>({t:k.t,o:-k.o,h:-k.l,l:-k.h,c:-k.c}));
let hi=Math.max(0,f.length-60);for(let i=hi+1;i<f.length;i++)if(f[i].h>f[hi].h)hi=i;let lo=Math.max(0,hi-60);for(let i=lo+1;i<=hi;i++)if(f[i].l<f[lo].l)lo=i;
const top=f[hi].h,base=f[lo].l,R=top-base;if(!(R>3*atr(f)))return null;
const pb=c.filter(k=>k.t>=f[hi].t+3600);if(pb.length<4)return null;const low=Math.min(...pb.map(k=>k.l)),depth=(top-low)/R;if(depth<.382||depth>.79)return null;
const ev=structure(c,2).evs.pop();if(!ev||ev.dir!==1||ev.i<c.length-2)return null;
const k=c[c.length-1],e=k.c,sl=low-.25*atr(c),r=e-sl;if(!(r>0)||k.c<=k.o||(top-e)<1.5*r)return null;
return{dir:d,entry:d*e,sl:d*sl,tp1:d*(e+r),tp2:d*top,t:k.t,leg:f[hi].t};}
function collectContinuation(sym,h1,m,out){const x=continuation(h1.slice(0,-1),m.slice(0,-1));if(!x||Date.now()/1000-(x.t+900)>CFG.regMaxAge)return;const rk=Math.abs(x.entry-x.sl);
out.push({key:"C|"+sym+"|"+x.dir+"|"+x.leg,sym,from:x.t+900,m,r:{...x,kind:"CONTINUATION",name:nm(sym),type:"Continuation · H1 trend pullback → M15 break",tp1s:"1R",rr1:1,rr2:Math.abs(x.tp2-x.entry)/rk,sub:"M15 · "+utc(x.t+900),when:utc(x.t+900)}});}
function tgCaption(r){const d=r.dir===1,z=ez(r),w=d?z.hi:z.lo,rk=Math.abs(w-r.sl),w1=Math.abs(r.tp1-w)/rk,w2=Math.abs(r.tp2-w)/rk;
return(d?"🟢 <b>LONG":"🔴 <b>SHORT")+" · "+r.name+"</b>\n"+r.type+"\n\nEntry zone: <code>"+fx(z.lo)+" – "+fx(z.hi)+"</code>\nSL: <code>"+fx(r.sl)+"</code>\nTP1: <code>"+fx(r.tp1)+"</code>"+(r.tp1s?" ("+r.tp1s+")":"")+"\nTP2: <code>"+fx(r.tp2)+"</code>\nR:R "+r.rr1.toFixed(1)+" / "+r.rr2.toFixed(1)+" (worst fill "+w1.toFixed(1)+" / "+w2.toFixed(1)+")"+(r.pending?"\n⏳ FORMING: "+(d?"BUY":"SELL")+" STOP at <code>"+fx(r.entry)+"</code>. Not live until price gets there. Valid 4h.":"\nSkip if price is already past <code>"+fx(w)+"</code>")+(r.extra?"\n"+r.extra:"")+"\n🕒 "+r.when;}

async function tgApi(method,f,retry=1){try{const r=await fetch("https://api.telegram.org/bot"+TG_TOKEN+"/"+method,{method:"POST",body:f});
if(r.ok)return true;const t=await r.text();console.log(method,"failed",r.status,t.slice(0,200));
if(r.status===429&&retry>0){let w=5;try{w=JSON.parse(t).parameters.retry_after||5;}catch(e){}await sleep((w+1)*1000);return tgApi(method,f,retry-1);}
return false;}catch(e){console.log(method,"error",e.message);return false;}}
async function tgSend(text,png){const f=new FormData();f.append("chat_id",TG_CHAT);f.append("parse_mode","HTML");
if(png){f.append("caption",text);f.append("photo",new Blob([png],{type:"image/png"}),"setup.png");if(await tgApi("sendPhoto",f))return true;f.delete("caption");f.delete("photo");}
f.append("text",text);return tgApi("sendMessage",f);}

function collectDaily(sym,dd,m,out){const now=Date.now()/1000;
dd.sigs.forEach(x=>{if(now-(x.t+900)>CFG.regMaxAge)return;
out.push({key:x.pending?"P|"+sym+"|"+x.kind+"|"+x.dir+"|"+x.draw[0][0][0]:"D|"+sym+"|"+x.kind+"|"+x.dir+"|"+x.t,sym,from:x.t+900,m,r:{...x,name:nm(sym),sub:"M15 · "+x.type+" · "+utc(x.t+900),when:utc(x.t+900),extra:"Daily bias: "+dd.lv.bias,
lines:[{p:dd.lv.pdh,l:"PDH",c:"#f59e0b"},{p:dd.lv.pdl,l:"PDL",c:"#38bdf8"}]}});});}
function collectScan(sym,a,m,out){if(!STAGES.includes(a.stage))return;const rk=Math.abs(a.entry-a.sl);
out.push({key:"S|"+sym+"|"+a.dir+"|"+a.z.lo.toPrecision(7)+"|"+a.z.hi.toPrecision(7)+"|"+a.stage,sym,from:m[m.length-1].t,m,r:{kind:"SCAN",dir:a.dir,name:a.name,entry:a.entry,sl:a.sl,tp1:a.t1,tp2:a.t2,tp1s:"",t:m[m.length-1].t,
rr1:Math.abs(a.t1-a.entry)/rk,rr2:Math.abs(a.t2-a.entry)/rk,type:"Scanner · "+a.stage+" · "+a.z.kinds.join(" + ")+" ("+(a.rev?"reversal":"continuation")+")",
sub:"M15 zone "+fx(a.z.lo)+" - "+fx(a.z.hi)+" · "+a.time,
extra:(a.tg?"Trigger: M5 "+a.tg.m5.type+" + M1 "+a.tg.m1.type:"Armed, waiting for M1/M5 trigger")+" · POI "+a.poiScore+"/100",when:a.time,zone:{lo:a.z.lo,hi:a.z.hi,dir:a.dir}}});}

async function scanSymbol(ws,sym,out){const s={};
s.h4=await getC(ws,sym,"H4");await sleep(DELAY);s.h1=await getC(ws,sym,"H1");await sleep(DELAY);
try{s.d1=await getC(ws,sym,"D1");}catch(e){if(e.message==="closed"||e.message==="timeout")throw e;}await sleep(DELAY);
try{s.w1=await getC(ws,sym,"W1");}catch(e){if(e.message==="closed"||e.message==="timeout")throw e;}await sleep(DELAY);
const m=await getC(ws,sym,"M15");await sleep(DELAY);
try{collectStructure(sym,s.h1,m,out);}catch(e){console.log("structure error",sym,e.message);}
let a=null;try{a=analyze(s,m);}catch(e){console.log("analyze error",sym,e.message);}
let dd=null;try{dd=s.d1?daily(s.d1,m):null;}catch(e){console.log("daily error",sym,e.message);}
if(dd)collectDaily(sym,dd,m,out);
try{collectContinuation(sym,s.h1,m,out);}catch(e){console.log("continuation error",sym,e.message);}
try{const m5=await getC(ws,sym,"M5");await sleep(DELAY);collect5m(sym,m5,dd&&dd.lv.bias,out);}catch(e){if(e.message==="closed"||e.message==="timeout")throw e;console.log("5m error",sym,e.message);}
if(a){try{if(a.stage==="ARMED"){const tg=await trigger(ws,sym,a.dir,a.z);if(tg){a.stage="TRIGGERED";a.tg=tg;a.components.entry=10;a.score=Math.min(100,a.score+10);a.sc=a.score;a.poiScore=a.score;}}
a.name=nm(sym);a.time=utc(m[m.length-2].t+900);collectScan(sym,a,m,out);}catch(e){if(e.message==="closed"||e.message==="timeout")throw e;console.log("scanner error",sym,e.message);}}}

async function scanAll(ws){const out=[];await CT.discover(ws,WATCH,OPEN,{V,BC,SJ,SY});
const syms=Object.keys(WATCH).filter(s=>OPEN[s]!==false);let i=0,fatal=null,ok=0;
async function worker(){while(!fatal){const sym=syms[i++];if(!sym)return;
try{await scanSymbol(ws,sym,out);ok++;}catch(e){if(e.message==="closed"||e.message==="timeout"){fatal=e;return;}console.log("skip",sym,e.message);}}}
await Promise.all(Array.from({length:CONC},worker));
console.log("scanned",ok,"of",syms.length,"symbols,",out.length,"candidate alerts"+(fatal?" (stopped early: "+fatal.message+")":""));
return out;}

function muted(T,sym,kind,now,cfg){let n=0,sum=0;for(const k in T){const s=T[k];if(s.sym!==sym||s.kind!==kind||s.status==="CANCELLED"||s.closed==null||s.r==null||s.closed>now||now-s.closed>2592e3)continue;n++;sum+=s.r;}return n>=cfg.autoOffN&&sum<cfg.autoOffR;}
function gateSig(T,sym,x,now,day0,cfg){if(cfg.legacy)return"";
for(const k in T){const s=T[k];if(s.sym!==sym||s.kind!==x.kind||s.status==="CANCELLED")continue;
if(s.closed==null||s.closed>now)return"already active";
if(now-s.closed<cfg.cooldownSec)return"cooldown";
if(cfg.sameDirLoss&&s.dir===x.dir&&s.status==="LOSS"&&s.closed>=day0)return"same side lost today";}
return muted(T,sym,x.kind,now,cfg)?"muted setup":"";}
async function sendAll(out){const todo=out.filter(x=>!state.sent[x.key]&&!RS.sigs[x.key]).sort((a,b)=>!!a.r.pending-!!b.r.pending||a.r.t-b.r.t);
console.log("new alerts:",todo.length);let n=0;
for(const x of todo){const why=gateSig(RS.sigs,x.sym,{dir:x.r.dir,kind:x.r.kind||"SCAN"},Date.now()/1000,D0(),CFG);if(why){console.log("blocked",x.key,why);continue;}
if(n>=CFG.maxPerRun)break;
let png=null;try{png=x.r.map?mapPNG(x.h1,x.r):chartPNG(x.m,x.r);}catch(e){console.log("chart failed:",e.message);}
if(DRY){console.log("---\n"+tgCaption(x.r).replace(/<[^>]+>/g,"")+"\n(chart: "+(png?png.length+" bytes":"none")+")");
n++;if(png&&process.env.OUT_DIR)fs.writeFileSync(process.env.OUT_DIR+"/alert-"+n+".png",png);continue;}
if(await tgSend(tgCaption(x.r),png)){state.sent[x.key]=Date.now();n++;record(x);saveState();saveRes();}
await sleep(1500);}}

async function main(){
if(process.env.TEST_ALERT){if(!TG_TOKEN||!TG_CHAT){console.log("Set the TG_TOKEN and TG_CHAT secrets first.");process.exit(1);}
const ok=await tgSend("✅ <b>Synthetic PA Radar</b> server scanner is connected.",null);console.log(ok?"Test message sent.":"Test message failed.");process.exit(ok?0:1);}
if(!DRY&&(!TG_TOKEN||!TG_CHAT)){console.log("Missing TG_TOKEN or TG_CHAT secret.");process.exit(1);}
let ws=null;
for(let a=0;a<3&&!ws;a++){try{ws=await CT.connect();}catch(e){console.log("connect failed:",e.message);await sleep(2000);}}
if(!ws){console.log("Could not connect to cTrader.");process.exit(1);}
let out=[],scanFailed=false,trackFailed=false;
try{out=await scanAll(ws);}catch(e){scanFailed=true;console.error("scan error:",e.stack||e.message);}
let done=[];
try{done=await trackOpen(ws);}catch(e){trackFailed=true;console.error("track error:",e.stack||e.message);}
try{ws.close();}catch(e){}
if(!scanFailed){await sendAll(out);if(!DRY)await report(done);}
if(!DRY){saveState();saveRes();}
if(scanFailed||trackFailed)process.exitCode=1;}

if(require.main===module){setTimeout(()=>{console.log("Run timed out.");process.exit(1);},7*60*1000).unref();
main().catch(e=>{console.log("fatal:",e.message);process.exit(1);});}
module.exports={continuation,collect5m,mapPNG,collectStructure,judge,summary,RS,scanAll,sendAll,chartPNG,tgCaption,entrySequence,scoreSetup,setCanvas:f=>{createCanvas=f;},WATCH,OPEN,state};
