/* Lets the drag-to-reorder panels work with a finger. Phones don't fire HTML5 drag events
   reliably, so a touch on a grip is replayed as dragstart / dragover / drop / dragend and each page's
   existing reorder code runs unchanged. Only elements marked data-grip (or .grip / .handle) start it,
   so the rest of the page still scrolls normally. */
(()=>{
const GRIP=".grip,.handle,[data-grip]";
const css=document.createElement("style");
css.textContent=`@media (pointer:coarse){${GRIP.split(",").map(s=>s).join(",")}{touch-action:none;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;
display:inline-flex;align-items:center;justify-content:center;min-width:40px;min-height:40px;margin:-8px -4px -8px -12px;font-size:19px!important;opacity:1!important}}`;
document.head.append(css);
let src=null,dt=null,x=0,y=0,raf=0;
const fire=(el,type)=>el&&el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt,clientX:x,clientY:y}));
const over=()=>{const el=document.elementFromPoint(x,y);if(el)fire(el,"dragover");return el;};
function edge(){                                   // keep scrolling while the finger rests near an edge
  if(!src)return;
  const m=90,h=innerHeight,v=y<m?-(m-y)/6:y>h-m?(y-h+m)/6:0;
  if(v){scrollBy(0,v);over();}
  raf=requestAnimationFrame(edge);
}
function end(drop){
  if(!src)return;
  cancelAnimationFrame(raf);const s=src;src=null;
  if(drop)fire(document.elementFromPoint(x,y),"drop");
  fire(s,"dragend");
}
document.addEventListener("touchstart",e=>{
  if(src){end(false);return;}
  const g=e.touches.length===1&&e.target.closest&&e.target.closest(GRIP);if(!g)return;
  const d=g.closest('[draggable="true"]');if(!d)return;
  e.preventDefault();                              // no scroll, no iOS long-press preview
  x=e.touches[0].clientX;y=e.touches[0].clientY;
  try{dt=new DataTransfer();}catch(_){dt=null;}
  src=d;fire(d,"dragstart");raf=requestAnimationFrame(edge);
},{passive:false});
document.addEventListener("touchmove",e=>{
  if(!src)return;e.preventDefault();x=e.touches[0].clientX;y=e.touches[0].clientY;over();
},{passive:false});
document.addEventListener("touchend",()=>end(true));
document.addEventListener("touchcancel",()=>end(false));
})();
