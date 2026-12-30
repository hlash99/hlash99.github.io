/* iPhone Duo support shared by the hub and its dashboards. Load it in <head>.

   1. Touch basics on every phone: form fields at 16px, so iOS does not zoom in on focus.
   2. The outer screen: Safari lays a page out beside an 84pt strip that holds its own controls and fills
      that strip with the flat html color. Content that overflows to the RIGHT is painted there, so with the
      strip on the right the page's glow (.aurora) runs through it, and the free gap between Safari's buttons
      gets a few shortcuts: the first tiles on the hub, home / previous / next section elsewhere.
      With the strip on the left nothing can be painted there, so the glow fades out toward it instead.

   Everything is measured. If Safari changes, or on any other device, the strip is not found and the page is
   left exactly as it was. Every shortcut also exists on the page itself. */
(()=>{
const D=document,R=D.documentElement,HUB=location.pathname==="/"||location.pathname==="/index.html";
const PIN=CSS.supports("animation-timeline: scroll(root block)");
const FIELD=["input:not([type=checkbox]):not([type=radio]):not([type=range])","textarea","select"];
const typing=()=>!!D.activeElement&&D.activeElement.matches(FIELD.join());      // asked fresh each time: a removed field reports no blur
const css=D.createElement("style");
css.textContent=`
@media (pointer:coarse){input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]),select,textarea{font-size:16px!important}}
html[data-strip=l] .aurora{-webkit-mask-image:linear-gradient(90deg,transparent,#000 150px);mask-image:linear-gradient(90deg,transparent,#000 150px)}
html[data-strip=r]{touch-action:pan-y pinch-zoom;overscroll-behavior-x:none}
html[data-strip=r],html[data-strip=r] body{overflow-x:visible!important}
html[data-strip=r] body{position:relative}
html[data-strip=r] body>*{overflow-x:clip}
html[data-strip=r] body>.aurora{display:none}
.duo{display:none}
html[data-strip=r] body>.duo{display:block;position:absolute;top:0;left:0;height:100%;width:calc(100% + var(--strip));overflow:hidden;pointer-events:none}
.duo-glow{z-index:-1}.duo-rail{z-index:9}
.duo-glow>.aurora{position:absolute!important;inset:auto!important;top:0!important;left:0!important;width:100%!important;height:calc(100lvh + 90px)!important}
.duo-pin{position:absolute;top:0;left:0;width:100%;height:100%}
html[data-strip=r] .duo-pin,html[data-strip=r] .duo-glow>.aurora{animation:duoPin linear both!important;animation-timeline:scroll(root block)!important}
@keyframes duoPin{to{transform:translateY(var(--duo-max,0px))}}
.duo-keys{position:absolute;left:calc(100% - var(--strip));top:var(--duo-y);width:72px;transform:translateY(-50%);display:grid;justify-items:center;gap:8px;transition:opacity .18s}
.duo-keys b{display:grid;place-items:center;width:48px;height:48px;border-radius:50%;font:400 21px/1 -apple-system,sans-serif;color:#fff;
background:rgba(150,162,180,.2);border:1px solid rgba(255,255,255,.16);box-sizing:border-box;transition:transform .12s,background .12s}
.duo-keys b.on{transform:scale(.9);background:rgba(190,202,220,.5)}
.duo-keys b.end{opacity:.35}
.duo-keys svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
/* Safari fills the strip with the lock screen's own flat color: without the lock's glow no edge shows */
html[data-strip] #gate{background-image:none!important}
html.dash-locked .duo-keys,html:has(${FIELD.map(f=>f+":focus")}) .duo-keys{opacity:0}`;
D.head.append(css);

const coarse=matchMedia("(pointer:coarse)"),icon=d=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
let glow,rail,pin,keys,acts=[],strip="";

/* where Safari's strip is: "r", "l" or "" for none. clientWidth, not innerWidth: a pinch must not count. */
function find(){
  const w=outerWidth-R.clientWidth;
  // squarer than any ordinary phone: those also have unused margins beside the page when held sideways
  const a0=Math.min(screen.width,screen.height),b0=Math.max(screen.width,screen.height);
  if(!coarse.matches||navigator.standalone||a0>500||b0/a0>1.6||w<60||w>110)return["",0];
  if(outerWidth<outerHeight)return["r",w];
  const a=screen.orientation?screen.orientation.angle:(window.orientation+360)%360;
  return[a===270?"r":a===90?"l":"",w];
}
function build(){
  const mk=c=>{const e=D.createElement("div");e.className="duo "+c;e.setAttribute("aria-hidden","true");return e;};
  const a=D.querySelector("body>.aurora");
  if(a){glow=mk("duo-glow");glow.append(a.cloneNode(true));D.body.append(glow);}
  if(PIN&&!R.hasAttribute("data-no-rail")){
    rail=mk("duo-rail");pin=D.createElement("div");pin.className="duo-pin";keys=D.createElement("div");keys.className="duo-keys";
    pin.append(keys);rail.append(pin);D.body.append(rail);
  }
}
/* where each section starts, top to bottom: the panel itself when a heading opens one, so its edge shows too;
   a page without sections moves by the screenful */
function heads(){
  const y=new Set();
  D.querySelectorAll("h2,.blk,.block,.panel").forEach(e=>{
    if(!e.getClientRects().length||e.closest(".duo"))return;
    const box=e.closest(".blk,.block,.panel,section,.card"),t=e.getBoundingClientRect().top,b=box?box.getBoundingClientRect().top:t;
    y.add(Math.round((t-b<60?b:t)+scrollY));
  });
  return[...y].sort((a,b)=>a-b).filter((t,i,l)=>!i||t-l[i-1]>70);
}
function top(){const h=D.querySelector("header");return h&&/sticky|fixed/.test(getComputedStyle(h).position)?h.offsetHeight+12:14;}
function go(dir){
  const pad=top(),h=heads(),here=scrollY+pad,end=R.scrollHeight-innerHeight;
  const min=dir>0?80:6;                                                     // a heading already near the top is not "next"
  let y=h.length>2?(dir>0?h.find(t=>t>here+min):h.filter(t=>t<here-min).pop()):undefined;
  if(y!==undefined)y-=pad;else y=dir<0&&h.length>2?0:scrollY+dir*innerHeight*.85;
  scrollTo({top:Math.max(0,Math.min(end,y)),behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth"});
}
function fill(){
  if(!keys)return;
  const n=outerWidth<outerHeight?4:2;
  if(HUB){
    const cards=[...D.querySelectorAll("a.card[data-name]")].slice(0,n);
    acts=cards.map(c=>({html:(c.querySelector(".ic")||{}).textContent||"•",run:()=>{location.href=c.href;}}));
  }else{
    const home={html:icon("M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"),run:()=>{location.href="/";}};
    const up={html:icon("M6 14.5 12 8.5l6 6"),run:()=>go(-1),end:()=>scrollY<4},down={html:icon("M6 9.5l6 6 6-6"),run:()=>go(1),end:()=>scrollY>R.scrollHeight-innerHeight-4};
    acts=R.scrollHeight<innerHeight*1.6?[home]:n>2?[home,up,down]:[home,down];
  }
  const html=acts.map(a=>`<b>${a.html}</b>`).join("");
  if(keys.innerHTML!==html)keys.innerHTML=html;
  ends();
}
const ends=()=>acts.forEach((a,i)=>keys.children[i]&&keys.children[i].classList.toggle("end",!!(a.end&&a.end())));
function measure(){
  if(strip!=="r")return;
  R.style.setProperty("--duo-max",Math.max(0,R.scrollHeight-innerHeight)+"px");
  R.style.setProperty("--duo-y",(outerWidth<outerHeight?412:207)+"px");        // middle of the free gap
}
function update(){
  const [s,w]=find();
  if(s&&!rail&&!glow)build();
  strip=s;
  if(s){R.dataset.strip=s;R.style.setProperty("--strip",w+"px");}else delete R.dataset.strip;
  measure();if(s==="r")fill();
}

/* Safari reports a touch in the strip but not which element it hit, so the button is found by position */
const hit=t=>keys?[...keys.children].findIndex(b=>{const r=b.getBoundingClientRect();return t.clientX>=r.left-6&&t.clientX<=r.right+6&&t.clientY>=r.top-4&&t.clientY<=r.bottom+4;}):-1;
let down=null;
const release=()=>{if(down&&keys.children[down.i])keys.children[down.i].classList.remove("on");down=null;};
addEventListener("touchstart",e=>{
  if(strip!=="r"||!keys||e.touches.length!==1||R.classList.contains("dash-locked")||typing()){release();return;}
  const t=e.touches[0],i=t.clientX>R.clientWidth?hit(t):-1;
  if(i>=0){down={i,x:t.clientX,y:t.clientY};keys.children[i].classList.add("on");}
},{passive:true,capture:true});
addEventListener("touchmove",e=>{if(down&&Math.hypot(e.touches[0].clientX-down.x,e.touches[0].clientY-down.y)>10)release();},{passive:true,capture:true});
addEventListener("touchend",e=>{if(!down)return;const i=down.i,ok=hit(e.changedTouches[0])===i;release();if(ok&&acts[i])acts[i].run();},{passive:true,capture:true});
addEventListener("touchcancel",release,{passive:true,capture:true});

addEventListener("scroll",()=>{if(strip!=="r")return;if(scrollX)scrollTo(0,scrollY);if(keys)ends();},{passive:true});
let t=0;const soon=()=>{clearTimeout(t);t=setTimeout(update,120);};
addEventListener("resize",()=>{update();soon();});
addEventListener("orientationchange",soon);addEventListener("pageshow",soon);
function start(){update();new ResizeObserver(()=>{if(strip==="r"){measure();soon();}}).observe(D.body);
  if(HUB)new MutationObserver(()=>{if(strip==="r")soon();}).observe(D.querySelector(".wrap")||D.body,{childList:true,subtree:true});}
D.readyState==="loading"?addEventListener("DOMContentLoaded",start):start();
})();
