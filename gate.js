/* Shared lock for the hub and its private dashboards (property, assets, gas, dentist).
   Their data files are encrypted; the password derives the key (PBKDF2), which this browser then
   remembers for every page on this site. Load it first in <body>: it covers the page until unlocked.
     dash.json("data.enc.json") / dash.text(...)  wait for the unlock, then fetch and decrypt.
   The matching encrypt side is scripts/vault.py in each dashboard's repo. */
(()=>{
const SALT="x/YTm4MvjntdUVvNDTzugw==",ITER=600000,CHECK="c3358b5c4f3bf4df574c53fdebb035afba1562b458f9641010b793436c82ac25",KEY="dash_key";
const sub=crypto.subtle,utf=s=>new TextEncoder().encode(s);
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
const join=(a,b)=>{const c=new Uint8Array(a.length+b.length);c.set(a);c.set(b,a.length);return c;};
const part=async(raw,l)=>new Uint8Array(await sub.digest("SHA-256",join(raw,utf(l))));
const good=async raw=>[...await part(raw,"check")].map(b=>b.toString(16).padStart(2,"0")).join("")===CHECK;
/* storage can THROW (Safari "Block All Cookies", strict private modes): then the key lives only
   in this page and the password is asked on every visit */
let stored=null;try{stored=localStorage.getItem(KEY);localStorage.removeItem("hub_gate");}catch(e){}
const forget=()=>{try{localStorage.removeItem(KEY);}catch(e){}};
let open;const unlocked=new Promise(r=>open=r);

function ask(){
  let gate=document.getElementById("gate");
  if(!gate){
    const st=document.createElement("style");
    st.textContent=`html.dash-locked,html.dash-locked body{overflow:hidden!important}
#gate{position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:radial-gradient(900px 600px at 20% -10%,#1b2350,transparent 60%),#070b18;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#e8eefc}
#gate .box{background:#101b2b;border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:34px 34px 28px;width:min(340px,88vw);box-sizing:border-box;text-align:center;box-shadow:0 24px 70px rgba(0,0,0,.55)}
#gate .lock{font-size:34px;margin-bottom:8px}
#gate h1{font-size:19px;line-height:1.3;margin:0 0 4px;color:#e8eefc;background:none}
#gate p{color:#9fb0cc;font-size:13px;margin:0 0 18px}
#gate input{box-sizing:border-box;width:100%;padding:11px 14px;border-radius:11px;border:1px solid rgba(255,255,255,.16);background:#070d17;color:#e8eefc;font-size:16px;text-align:center}
#gate button{margin-top:12px;width:100%;padding:11px;border-radius:11px;border:0;cursor:pointer;background:linear-gradient(90deg,#8b7bff,#22d3ee);color:#0a0a22;font-size:15px;font-weight:700}
#gate button:disabled{opacity:.6}
#gate .err{color:#f87171;font-size:12.5px;min-height:17px;margin-top:10px}`;
    document.head.append(st);
    gate=document.createElement("div");gate.id="gate";
    gate.innerHTML='<form class="box" id="gateForm"><div class="lock">🔒</div><h1></h1><p>Enter the dashboard password to continue</p><input id="gatePw" type="password" autocomplete="current-password" aria-label="Password" placeholder="password"><button type="submit">Unlock</button><div class="err" id="gateErr" role="alert"></div></form>';
    gate.querySelector("h1").textContent=document.title;
    document.body.prepend(gate);
  }
  document.documentElement.classList.add("dash-locked");
  const pw=document.getElementById("gatePw"),err=document.getElementById("gateErr"),btn=gate.querySelector("button");
  pw.focus();
  document.getElementById("gateForm").addEventListener("submit",async e=>{
    e.preventDefault();if(btn.disabled)return;
    btn.disabled=true;err.textContent="";gate.classList.remove("deny");
    try{
      const base=await sub.importKey("raw",utf(pw.value),"PBKDF2",false,["deriveBits"]);
      const raw=new Uint8Array(await sub.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:bytes(SALT),iterations:ITER},base,256));
      if(await good(raw)){
        try{localStorage.setItem(KEY,btoa(String.fromCharCode(...raw)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""));}catch(e){}
        gate.remove();document.documentElement.classList.remove("dash-locked");open(raw);return;
      }
      void gate.offsetWidth;gate.classList.add("deny");err.textContent="wrong password";pw.select();
    }catch(x){err.textContent="could not unlock in this browser";console.error(x);}
    btn.disabled=false;
  });
}

async function text(url){
  const raw=await unlocked;
  const r=await fetch(url+(url.includes("?")?"&":"?")+"_="+Math.floor(Date.now()/60000));
  if(!r.ok)throw new Error("HTTP "+r.status);
  const box=await r.json(),iv=bytes(box.iv),ct=bytes(box.ct);
  const mk=await sub.importKey("raw",await part(raw,"mac"),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  if(!await sub.verify("HMAC",mk,bytes(box.mac),join(iv,ct)))throw new Error("could not decrypt "+url);
  const ek=await sub.importKey("raw",await part(raw,"enc"),"AES-CBC",false,["decrypt"]);
  const z=await sub.decrypt({name:"AES-CBC",iv},ek,ct);
  return new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
}
window.dash={unlocked,text,json:u=>text(u).then(JSON.parse)};

if(stored){
  document.getElementById("gate")?.remove();      // remembered: no flash of the password box
  let raw=null;try{raw=bytes(stored);}catch(e){}
  (raw?good(raw):Promise.resolve(false)).then(ok=>{
    if(ok)open(raw);else{forget();location.reload();}   // the password changed: ask again
  });
}else ask();
})();
