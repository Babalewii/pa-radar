/* H1 structure map + M15 entry. Closed candles only: {o,h,l,c,t}. Shared by scan.js and index.html. */
(function(g){
const atr=(c,n=14)=>{let s=0,m=0;for(let i=Math.max(1,c.length-n);i<c.length;i++,m++){const p=c[i-1].c,q=c[i];s+=Math.max(q.h-q.l,Math.abs(q.h-p),Math.abs(q.l-p));}return s/(m||1);};
const inv=c=>c.map(k=>({t:k.t,o:-k.o,h:-k.l,l:-k.h,c:-k.c}));
const pivots=(c,k,key,better)=>{const out=[];for(let i=k;i<c.length-k;i++){let ok=true;for(let j=i-k;j<=i+k;j++)if(j!==i&&!better(c[i][key],c[j][key])&&!(j>i&&c[i][key]===c[j][key]))ok=false;if(ok)out.push({i,t:c[i].t,p:c[i][key]});}return out;};
// Bearish orientation. Bullish setups run on price-inverted candles.
function bear(h1,m15){
 const H=pivots(h1,3,"h",(a,b)=>a>b),L=pivots(h1,3,"l",(a,b)=>a<b),a=atr(h1);let brk=null;
 // latest break of structure: first H1 close under a confirmed swing low
 for(const s of L)for(let i=s.i+4;i<h1.length;i++)if(h1[i].c<s.p){if(!brk||i>brk.i||(i===brk.i&&s.i>brk.s.i))brk={i,s};break;}
 if(!brk)return null;
 const sh=H.filter(x=>x.i<brk.i&&x.p>brk.s.p+a).pop();if(!sh)return null;
 const zone={lo:brk.s.p-.25*a,hi:brk.s.p+.25*a},choch={lo:sh.p-.25*a,hi:sh.p+.25*a};
 if(h1.slice(brk.i).some(k=>k.c>choch.hi))return null;
 // descending trendline: no candle body may cut it, from first anchor to the break
 let line=null;
 for(const x of H)for(const y of H){if(y.i-x.i<8||y.p>=x.p||y.i>brk.i)continue;
  const m=(y.p-x.p)/(y.i-x.i),at=i=>x.p+m*(i-x.i);let ok=true;
  for(let i=x.i+1;i<=brk.i;i++)if(i!==y.i&&Math.max(h1[i].o,h1[i].c)>at(i)){ok=false;break;}
  if(ok&&(!line||brk.i-x.i>brk.i-line.x.i))line={x,y,end:{t:h1[h1.length-1].t,p:at(h1.length-1)}};}
 const since=m15.filter(k=>k.t>=h1[brk.i].t+3600),k=since[since.length-1],before=since.slice(0,-1);
 const map={zone,choch,line,bos:{t:h1[brk.i].t,p:brk.s.p},atr:a};let sig=null;
 if(k&&before.length){
  const reclaimed=before.some(q=>q.c>zone.hi);
  if(!reclaimed&&k.h>=zone.lo&&k.c<zone.lo&&k.c<k.o){ // A: retest and rejection
   const e=k.c,sl=Math.max(zone.hi,k.h)+.25*a,r=sl-e;sig={scenario:"A",dir:-1,entry:e,sl,tp1:e-r,tp2:e-2.5*r,t:k.t};}
  else if(reclaimed&&k.l<=zone.hi&&k.c>zone.hi&&k.c>k.o){ // B: reclaim, then hold
   const e=k.c,sl=Math.min(zone.lo,k.l)-.25*a,r=e-sl,tp2=choch.lo;
   if(tp2-e>=1.5*r)sig={scenario:"B",dir:1,entry:e,sl,tp1:e+r,tp2,t:k.t};}
 }
 return{map,sig};}
function analyze(h1,m15){
 if(h1.length<60||m15.length<10)return[];
 const out=[];const s=bear(h1,m15);if(s)out.push({side:-1,...s});
 const b=bear(inv(h1),inv(m15));
 if(b){const n=v=>-v,box=z=>({lo:-z.hi,hi:-z.lo}),pt=q=>({t:q.t,p:-q.p}),m=b.map;
  out.push({side:1,map:{zone:box(m.zone),choch:box(m.choch),bos:pt(m.bos),atr:m.atr,line:m.line&&{x:pt(m.line.x),y:pt(m.line.y),end:pt(m.line.end)}},
   sig:b.sig&&{...b.sig,dir:-b.sig.dir,entry:n(b.sig.entry),sl:n(b.sig.sl),tp1:n(b.sig.tp1),tp2:n(b.sig.tp2)}});}
 // keep only the most recent break
 return out.sort((x,y)=>y.map.bos.t-x.map.bos.t).slice(0,1);}
const api={analyze,atr};if(typeof module!=="undefined")module.exports=api;else g.PAEngine=api;
})(this);
