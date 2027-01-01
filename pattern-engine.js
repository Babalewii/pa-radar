/* Institutional pattern + AMD engine. Closed-candle input only: {o,h,l,c,t}. */
(function(root,factory){const api=factory();if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.PA_PATTERN_ENGINE=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const DEFAULTS={Swing_Lookback:3,ATR_Buffer_Multiplier:.25,Momentum_ATR_Factor:1.5,AMD_Min_Bars:8,Range_Multiplier:1.2,Sweep_Buffer:.15,Touch_ATR_Fraction:.18,Min_Touches:3};
const finite=x=>Number.isFinite(x);
function atr(c,n=14){if(!Array.isArray(c)||c.length<n+1)return 0;let s=0;for(let i=c.length-n;i<c.length;i++){const p=c[i-1],q=c[i];s+=Math.max(q.h-q.l,Math.abs(q.h-p.c),Math.abs(q.l-p.c));}return s/n;}
function fractals(c,k){const out=[];for(let i=k;i<c.length-k;i++){let hi=true,lo=true;for(let j=i-k;j<=i+k;j++){if(j===i)continue;if(c[j].h>=c[i].h)hi=false;if(c[j].l<=c[i].l)lo=false;}if(hi)out.push({i,p:c[i].h,type:"H"});if(lo)out.push({i,p:c[i].l,type:"L"});}return out;}
function line(a,b){const m=(b.p-a.p)/(b.i-a.i);return{m,c:a.p-m*a.i,at:i=>m*i+a.p};}
function zeroCut(c,L,from,to,side,eps){for(let i=from+1;i<to;i++){const y=L.at(i),q=c[i];if(side==="upper"&&Math.max(q.o,q.c)>y+eps)return false;if(side==="lower"&&Math.min(q.o,q.c)<y-eps)return false;}return true;}
function linePatterns(c,cfg,a){const k=cfg.Swing_Lookback,sw=fractals(c,k),out=[];if(sw.length<6)return out;const tol=Math.max(a*cfg.Touch_ATR_Fraction,1e-10);
for(const type of ["H","L"]){const pts=sw.filter(x=>x.type===type).slice(-10);if(pts.length<3)continue;
for(let x=0;x<pts.length-2;x++)for(let y=x+1;y<pts.length-1;y++)for(let z=y+1;z<pts.length;z++){const p=[pts[x],pts[y],pts[z]],L=line(p[0],p[2]);if(!finite(L.m)||Math.abs(L.m)<1e-12)continue;
if(Math.abs(p[1].p-L.at(p[1].i))>tol)continue;const side=type==="H"?"upper":"lower";if(!zeroCut(c,L,p[0].i,p[2].i,side,Math.max(a*.015,1e-10)))continue;
let touches=0;for(const q of pts)if(q.i>=p[0].i&&q.i<=p[2].i&&Math.abs(q.p-L.at(q.i))<=tol)touches++;
if(touches<cfg.Min_Touches)continue;
out.push({type:type==="H"?"RESISTANCE_TRENDLINE":"SUPPORT_TRENDLINE",side,points:p.map(q=>({i:q.i,t:c[q.i].t,price:q.p})),slope:L.m,intercept:L.c,touches,valid:true});}}
const highs=out.filter(x=>x.side==="upper"),lows=out.filter(x=>x.side==="lower");
for(const u of highs)for(const d of lows){const start=Math.max(u.points[0].i,d.points[0].i),end=Math.min(u.points[2].i,d.points[2].i);if(end-start<k*3)continue;const w0=u.slope*start+u.intercept-(d.slope*start+d.intercept),w1=u.slope*end+u.intercept-(d.slope*end+d.intercept);if(w0<=0||w1<=0)continue;
const conv=u.slope<d.slope&&w1<w0;const bothDown=u.slope<0&&d.slope<0,flatLower=Math.abs(d.slope)*(end-start)<=a*.25;
let name=null;if(conv&&bothDown)name=flatLower?"DESCENDING_TRIANGLE":"FALLING_WEDGE";else if(conv&&u.slope<0&&d.slope>0)name="SYMMETRICAL_TRIANGLE";else if(Math.abs(w1-w0)<=w0*.25&&u.slope*d.slope>0)name="CHANNEL";
if(name)out.push({type:name,upper:u,lower:d,converging:conv,valid:true});}
return out;}
function zonePatterns(c,cfg,a,sw){const out=[],buf=a*cfg.ATR_Buffer_Multiplier,hs=sw.filter(x=>x.type==="H"),ls=sw.filter(x=>x.type==="L");
function add(kind,dir,ext,idx,extra){out.push({kind,dir,extreme:ext,index:idx,lo:ext-buf,hi:ext+buf,buffer:buf,valid:true,...extra});}
for(const [arr,dir,kind] of [[hs,-1,"DOUBLE_TOP"],[ls,1,"DOUBLE_BOTTOM"]])for(let j=1;j<arr.length;j++){const x=arr[j-1],y=arr[j];if(y.i-x.i<cfg.Swing_Lookback*2&&Math.abs(x.p-y.p)>buf)continue;if(Math.abs(x.p-y.p)<=buf)add(kind,dir,(x.p+y.p)/2,y.i,{anchors:[x,y]});}
for(let i=0;i+2<hs.length;i++){const a0=hs[i],head=hs[i+1],a1=hs[i+2];if(head.p>a0.p+buf&&head.p>a1.p+buf&&Math.abs(a0.p-a1.p)<=buf)add("HEAD_SHOULDERS",-1,(a0.p+a1.p)/2,a1.i,{anchors:[a0,head,a1]});}
for(let i=0;i+2<ls.length;i++){const a0=ls[i],head=ls[i+1],a1=ls[i+2];if(head.p<a0.p-buf&&head.p<a1.p-buf&&Math.abs(a0.p-a1.p)<=buf)add("INVERSE_HEAD_SHOULDERS",1,(a0.p+a1.p)/2,a1.i,{anchors:[a0,head,a1]});}
return out;}
function bullishReversal(c,i,z){const q=c[i],p=c[i-1],body=Math.abs(q.c-q.o),lo=Math.min(q.o,q.c),up=q.h-Math.max(q.o,q.c),dn=lo-q.l,engulf=q.c>q.o&&p.c<p.o&&q.c>=p.o&&q.o<=p.c,pin=dn>=Math.max(body*1.8,1e-12)&&up<=body*.8;return q.l<=z.hi&&q.h>=z.lo&&q.c>z.hi&&(engulf||pin);}
function bearishReversal(c,i,z){const q=c[i],p=c[i-1],body=Math.abs(q.c-q.o),up=q.h-Math.max(q.o,q.c),dn=Math.min(q.o,q.c)-q.l,engulf=q.c<q.o&&p.c>p.o&&q.c<=p.o&&q.o>=p.c,pin=up>=Math.max(body*1.8,1e-12)&&dn<=body*.8;return q.l<=z.hi&&q.h>=z.lo&&q.c<z.lo&&(engulf||pin);}
function displacement(q,a,cfg,dir){const body=Math.abs(q.c-q.o),uw=q.h-Math.max(q.o,q.c),lw=Math.min(q.o,q.c)-q.l;return (q.c-q.o)*dir>0&&body>=cfg.Momentum_ATR_Factor*a&&uw<=body*.2&&lw<=body*.2;}
function zoneEntry(c,z,cfg,a){const n=c.length;if(n<3)return null;const q=c[n-1],dir=z.dir;
if((dir===1?bullishReversal(c,n-1,z):bearishReversal(c,n-1,z)))return{mode:"REJECTION",dir,entry:q.c,at:q.t,zone:z};
for(let b=Math.max(1,n-8);b<n;b++){const x=c[b],clean=dir===1?x.c>z.hi&&x.o<=z.hi:x.c<z.lo&&x.o>=z.lo;if(!clean)continue;
if(displacement(x,a,cfg,dir))return{mode:"MOMENTUM_OVERRIDE",dir,entry:x.c,at:x.t,zone:z,noRetest:true};
if(b===n-1)continue;
const touch=q.l<=z.hi&&q.h>=z.lo,reject=dir===1?q.c>z.hi&&q.c>q.o:q.c<z.lo&&q.c<q.o;if(touch&&reject)return{mode:"BREAKOUT_RETEST",dir,entry:q.c,at:q.t,breakAt:x.t,zone:z};}
return null;}
function amd(c,cfg,a,sw){const n=c.length,N=cfg.AMD_Min_Bars;if(n<N+2||!a)return{state:"NONE"};let box=null;
for(let end=n-2;end>=N-1&&end>=n-30;end--){const start=end-N+1,seg=c.slice(start,end+1),hi=Math.max(...seg.map(x=>x.h)),lo=Math.min(...seg.map(x=>x.l));if(hi-lo<a*cfg.Range_Multiplier){box={start,end,hi,lo,range:hi-lo};break;}}
if(!box)return{state:"NONE"};const recent=sw.filter(x=>x.i>=Math.max(0,box.start-30)&&x.i<=box.end),last=c[n-1],prev=c[n-2],sb=a*cfg.Sweep_Buffer;
let sweep=null,sweepIndex=-1;for(let j=Math.max(box.end+1,n-12);j<n-1;j++){const q=c[j],p=c[j-1];for(const d of [1,-1]){const level=d===1?box.hi:box.lo,ext=d===1?q.h>level+sb:q.l<level-sb,back=d===1?q.c<level:q.c>level,reverse=d===1?q.c<q.o:q.c>q.o,liq=recent.some(x=>d===1?x.type==="H"&&x.p<q.h&&x.p>=level-sb:x.type==="L"&&x.p>q.l&&x.p<=level+sb);if(ext&&liq&&(back||reverse)){sweep={dir:d,at:q.t,level,price:d===1?q.h:q.l};sweepIndex=j;break;}}if(sweep)break;}
if(!sweep)return{state:"ACCUMULATION",box};
const opposite=sweep.dir===1?box.lo:box.hi,dir=-sweep.dir;for(let j=sweepIndex+1;j<n;j++){const q=c[j],b=Math.abs(q.c-q.o),broke=dir===1?q.c>opposite&&q.c-q.o>=cfg.Momentum_ATR_Factor*a:q.c<opposite&&q.o-q.c>=cfg.Momentum_ATR_Factor*a;if(broke)return{state:"DISTRIBUTION",box,sweep,dir,entry:q.c,at:q.t,momentum:true};}
return{state:"MANIPULATION",box,sweep,expectedDistributionDir:dir};}
function lineEntry(c,p,cfg,a){const n=c.length,lines=[];if(p.upper)lines.push({line:p.upper,dir:1});if(p.lower)lines.push({line:p.lower,dir:-1});if(p.side==="upper")lines.push({line:p,dir:1});if(p.side==="lower")lines.push({line:p,dir:-1});
for(const item of lines){const dir=item.dir,L=item.line,buf=a*cfg.ATR_Buffer_Multiplier;for(let b=Math.max(1,n-8);b<n;b++){const x=c[b],level=L.slope!==undefined?L.slope*b+L.intercept:L.at(b),clean=dir===1?x.c>level&&x.o<=level:x.c<level&&x.o>=level;if(!clean)continue;const z={lo:level-buf,hi:level+buf,dir,kinds:[p.type+"_TRENDLINE"],fresh:false};if(displacement(x,a,cfg,dir))return{mode:"MOMENTUM_OVERRIDE",dir,entry:x.c,at:x.t,zone:z,linePattern:p.type,noRetest:true};if(b===n-1)continue;const q=c[n-1],touch=q.l<=z.hi&&q.h>=z.lo,reject=dir===1?q.c>z.hi&&q.c>q.o:q.c<z.lo&&q.c<q.o;if(touch&&reject)return{mode:"BREAKOUT_RETEST",dir,entry:q.c,at:q.t,breakAt:x.t,zone:z,linePattern:p.type};}}
return null;}
function analyze(c,options){const cfg={...DEFAULTS,...(options||{})};if(!Array.isArray(c)||c.length<Math.max(40,cfg.Swing_Lookback*2+10))return{patterns:[],zones:[],amd:{state:"NONE"},entry:null,atr:0,config:cfg};
const closed=c.slice(0,-1),a=atr(closed,14);if(!a)return{patterns:[],zones:[],amd:{state:"NONE"},entry:null,atr:0,config:cfg};const sw=fractals(closed,cfg.Swing_Lookback),patterns=linePatterns(closed,cfg,a),zones=zonePatterns(closed,cfg,a,sw),entries=zones.map(z=>zoneEntry(closed,z,cfg,a)).filter(Boolean),amdState=amd(closed,cfg,a,sw);
if(amdState.state==="DISTRIBUTION")entries.push({mode:"AMD_DISTRIBUTION",dir:amdState.dir,entry:amdState.entry,at:amdState.at,amd:amdState});
entries.sort((x,y)=>y.at-x.at);return{patterns,zones,amd:amdState,entry:entries[0]||null,atr:a,config:cfg};}
return{DEFAULTS,atr,fractals,line,linePatterns,zeroCut,zonePatterns,zoneEntry,lineEntry,amd,analyze};
});