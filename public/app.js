'use strict';
// Plan SG · cliente. Una sola página sin dependencias; los datos viven en el servidor (SQLite).

// ---------- Utilidades ----------
const $=s=>document.querySelector(s);
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parseYmd=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const addDays=(s,n)=>{const d=parseYmd(s);d.setDate(d.getDate()+n);return ymd(d)};
const dow=d=>(d.getDay()+6)%7;
const fmtDate=s=>parseYmd(s).toLocaleDateString('es-ES',{weekday:'short',day:'numeric',month:'short'});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt1=n=>(Math.round(n*10)/10).toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1});
const clone=o=>JSON.parse(JSON.stringify(o));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
let TODAY=ymd(new Date());
function toast(t){const el=$('#toast');el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>el.hidden=true,2200)}
function lsGet(k,f){try{const v=localStorage.getItem(k);return v?JSON.parse(v):f}catch(e){return f}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
const DAYN=[['L','Lunes'],['M','Martes'],['X','Miércoles'],['J','Jueves'],['V','Viernes'],['S','Sábado'],['D','Domingo']];

// ---------- Servidor ----------
let ST=null;            // estado completo que devuelve /api/state
let PID=lsGet('pid',null); // persona elegida en este dispositivo
let needLogin=false,loadErr=false;
let pending=lsGet('pending',[]); // escrituras sin enviar (sin conexión)
async function req(method,path,body){
  const headers=body!==undefined?{'Content-Type':'application/json'}:{};
  if(ST&&ST.account)headers['X-Account']=ST.account.id;
  const r=await fetch(path,{method,headers,body:body!==undefined?JSON.stringify(body):undefined,credentials:'same-origin'});
  if(r.status===401){needLogin=true;render();throw Object.assign(new Error('login'),{login:true})}
  if(r.status===409&&headers['X-Account']){localStorage.removeItem('cache');location.reload();throw Object.assign(new Error('account'),{login:true})} // en este móvil se ha entrado con otra cuenta
  if(!r.ok)throw Object.assign(new Error('http '+r.status),{status:r.status});
  return r.json();
}
// Cuenta con la que se ha entrado. Los datos guardados antes de haber cuentas son de la del administrador.
const accId=()=>(ST&&ST.account&&ST.account.id)||'admin';
const isAdmin=()=>!!(ST&&ST.account&&ST.account.admin);
const duo=()=>ST.profiles.length>1;
function accountSwitched(){ // al entrar con otra cuenta en el mismo móvil, no se heredan las preferencias de la anterior
  const prev=lsGet('acct',null)||(lsGet('pid',null)||lsGet('cache',null)?'admin':null),id=accId();
  lsSet('acct',id);if(!prev||prev===id)return false;
  ['pid','cache','budget','shopmode','shopmanual','shopsw','shopdrop'].forEach(k=>{try{localStorage.removeItem(k)}catch(e){}});
  return lsGet('acct',null)===id;
}
async function loadState(){
  try{ST=await req('GET','/api/state');needLogin=false;loadErr=false;if(accountSwitched())return location.reload();lsSet('cache',ST)}
  catch(e){if(!e.login){loadErr=true;if(!ST)ST=lsGet('cache',null)}}
  if(ST&&PID&&!ST.profiles.find(p=>p.id===PID))PID=null;
  render();
}
function write(method,path,body){
  pending.push({method,path,body,acc:accId()});lsSet('pending',pending);flush();
}
const mine=()=>pending.filter(w=>(w.acc||'admin')===accId()); // lo pendiente de otra cuenta espera a que vuelva a entrar
let flushing=false;
async function flush(){
  if(flushing||JOIN||!ST)return;flushing=true;
  try{
    let w;
    while((w=mine()[0])){
      try{const r=await req(w.method,w.path,w.body);if(r&&r.rev)ST.rev=r.rev}
      catch(e){if(e.login)break;
        if(![400,403,404].includes(e.status)){setTimeout(flush,15000);break} // si el servidor lo rechaza del todo, se descarta para no atascar el resto
        toast('Un cambio no se pudo guardar')}
      pending.splice(pending.indexOf(w),1);lsSet('pending',pending);
    }
  }finally{flushing=false;render.status&&render()}
}
window.addEventListener('online',flush);
async function poll(){
  if(JOIN||!ST||needLogin||mine().length||document.hidden)return;
  try{const r=await req('GET','/api/rev');if(r.rev!==ST.rev){const was=JSON.stringify(ST.docs)+JSON.stringify(ST.shared)+JSON.stringify(ST.profiles);await loadState();if(was===JSON.stringify(ST.docs)+JSON.stringify(ST.shared)+JSON.stringify(ST.profiles))return}}catch(e){}
}
setInterval(poll,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){const t=ymd(new Date());if(t!==TODAY){TODAY=t;render()}poll()}});

// ---------- Acceso a datos ----------
const me=()=>ST&&ST.profiles.find(p=>p.id===PID);
const docsOf=pid=>{const d=(ST.docs[pid] ||= {});d.weights ||= {};d.days ||= {};d.sessions ||= {};return d};
const S=new Proxy({},{get:(_,k)=>docsOf(PID)[k]});
const ROUTINES=()=>ST.shared.routines||{};
const BASE_MEALS=()=>ST.shared.meals||[];
const QUICK=()=>ST.shared.quick||[];
function save(col,id,data){docsOf(PID)[col][id]=data;render();write('PUT',`/api/docs/${PID}/${col}/${encodeURIComponent(id)}`,data)}
function remove(col,id){delete docsOf(PID)[col][id];render();write('DELETE',`/api/docs/${PID}/${col}/${encodeURIComponent(id)}`)}
function saveProfile(p){const i=ST.profiles.findIndex(x=>x.id===p.id);if(i>=0)ST.profiles[i]=p;else ST.profiles.push(p);const {id,...rest}=p;write('PUT','/api/profiles/'+id,rest);render()}
function saveShared(k,v){ST.shared[k]=v;write('PUT','/api/shared/'+k,v);render()}

// ---------- Plan de cada persona ----------
const DEF_SCHED={4:['d1','d2','rest','d3','d4','swim','rest'],3:['d1','rest','d2','rest','d3','swim','rest']};
const r50=n=>Math.round(n/50)*50;
function schedOf(p){return p.schedule&&p.schedule.length===7?p.schedule:DEF_SCHED[p.days||4]}
function weightsOf(pid){return Object.values(docsOf(pid).weights).filter(w=>w&&w.date&&typeof w.kg==='number').sort((a,b)=>a.date<b.date?-1:1)}
function weightOf(p){const w=weightsOf(p.id);return w.length?w[w.length-1].kg:Number(p.start)}
function calcTargets(p,weight){
  const w=Number(weight)||Number(p.start),h=Number(p.height),a=Number(p.age),male=p.sex!=='M';
  const bmr=10*w+6.25*h-5*a+(male?5:-161);
  const strength=schedOf(p).filter(x=>x&&x!=='rest'&&x!=='swim').length;
  const tdee=bmr*(strength>=4?1.5:strength===3?1.45:1.35);
  const goal=Number(p.goal);const dir=goal<w-0.4?-1:goal>w+0.4?1:0;
  let gym=dir<0?tdee-500:dir>0?tdee+250:tdee;
  const fl=male?1700:1350;gym=Math.max(gym,fl);
  return {gym:r50(gym),rest:r50(Math.max(fl,gym-200)),protein:Math.round(2*Math.min(w,Math.max(goal,w*0.85))/5)*5,tdee:r50(tdee),
    rate:dir<0?(w<70?0.4:0.5):dir>0?0.25:0,dir};
}
const mealFactor=p=>Math.min(1.3,Math.max(0.6,Math.round(calcTargets(p,weightOf(p)).gym/2250*20)/20));
function scaleIng(i,f){const [q,u,n,c]=i;if(u==='g'||u==='ml')return [Math.max(5,Math.round(q*f/5)*5),u,n,c];return [q,u,n,c]}
function mealsFor(p){
  const f=mealFactor(p);
  return BASE_MEALS().map(sl=>({...sl,opts:sl.opts.map(o=>({...o,kcal:Math.round(o.kcal*f/5)*5,p:Math.round(o.p*f),c:o.c==null?null:Math.round(o.c*f),f:o.f==null?null:Math.round(o.f*f),ing:(o.ing||[]).map(i=>scaleIng(i,f))}))}));
}
const ingText=i=>{const [q,u,n]=i;return (u==='ud'?(q==1?'':q+' '):q+' '+u+' ')+n.toLowerCase()};
const qtyIng=([q,u])=>u==='ud'?(q+(q==1?' unidad':' unidades')):q+' '+u;
const optDesc=o=>[(o.ing||[]).map(ingText).join(' + '),o.d].filter(Boolean).join('. ');

// Variables del perfil activo (se recalculan en cada render)
let P=null,PROFILE={},TARGET={},WEEK=[],MEALS=[],MEAL_F=1;
function applyProfile(){
  P=me();if(!P)return;
  const t=calcTargets(P,currentWeight());
  TARGET={gym:t.gym,rest:t.rest,protein:t.protein,tdee:t.tdee};
  PROFILE={start:Number(P.start),goal:Number(P.goal),rate:t.rate,dir:Number(P.goal)<Number(P.start)?-1:Number(P.goal)>Number(P.start)?1:0};
  const R=ROUTINES();
  WEEK=DAYN.map(([d,name],i)=>{let v=schedOf(P)[i]||'rest';if(v!=='rest'&&!R[v])v='rest';return {d,name,type:v==='rest'?'rest':v==='swim'?'swim':'gym',rid:v==='rest'?undefined:v}});
  MEAL_F=mealFactor(P);MEALS=mealsFor(P);
}
function currentWeight(){const w=weightsOf(PID);return w.length?w[w.length-1].kg:Number(me().start)}
function leftKg(){const c=currentWeight();return PROFILE.dir<0?Math.max(0,c-PROFILE.goal):PROFILE.dir>0?Math.max(0,PROFILE.goal-c):0}
function weekInfo(dateStr){return WEEK[dow(parseYmd(dateStr))]}
function dayDocOf(pid,d){return docsOf(pid).days[d]||{meals:{},eaten:{}}}
function dayDoc(d){return dayDocOf(PID,d)}
const COOK=[['nada','⚡ Nada','5 min',5],['poco','⏱ Poco','15 min',15],['tiempo','👩‍🍳 Tengo tiempo','sin límite',999]];
const cookMax=doc=>(COOK.find(c=>c[0]===(doc&&doc.cook))||COOK[2])[3];
function poolOf(slot,doc){const mx=cookMax(doc);const l=slot.opts.filter(o=>(Number(o.t)||0)<=mx);return l.length?l:slot.opts}
const dayKind=d=>{try{return weekInfo(d).type==='rest'?'descanso':'entreno'}catch(e){return 'entreno'}};
const UD_G={'Huevos':60,'Plátano':120,'Fruta':150,'Tomate':120,'Cebolla':150,'Yogur +Proteínas':120,'Tortillas de trigo':40,'Tortitas de arroz':8,'Latas de atún al natural':56,'Vasitos de arroz basmati':125,'Burger meat de pollo':110,'Loncha de queso light':20,'Pepino':200,'Ensalada en bolsa (ración)':100,'Bolsa de verduras para wok':300};
const ingGrams=([q,u,n])=>{n=n.replace(/ \((en vez de|quitado) .*$/,'');return u==='ud'&&UD_G[n]?' (≈ '+Math.round(q*UD_G[n])+' g)':''};
function chosenIn(meals,doc,d,slot){
  const id=doc.meals&&doc.meals[slot.k];let pool=poolOf(slot,doc);
  if(slot.k==='des'){const q=pool.filter(o=>(Number(o.t)||0)<=3);if(q.length)pool=q} // desayunos: por defecto, sin cocinar
  if(slot.k==='cen'){const ty=dayKind(d);const q=pool.filter(o=>o.dia===ty);if(q.length)pool=q} // cena según entreno o descanso
  return slot.opts.find(o=>o.id===id)||pool[(dow(parseYmd(d))+meals.indexOf(slot))%pool.length];
}
const macroTxt=o=>`${o.kcal} kcal · P ${o.p} g${o.c!=null?' · H '+o.c+' g':''}${o.f!=null?' · G '+o.f+' g':''}`;
function chosen(d,slot){return chosenIn(MEALS,dayDoc(d),d,slot)}
function totals(d){
  const doc=dayDoc(d);let pk=0,pp=0,ek=0,ep=0,ec=0,ef=0;
  MEALS.forEach(s=>{if(doc.skip&&doc.skip[s.k])return;const o=chosen(d,s);if(!o)return;pk+=o.kcal;pp+=o.p;if(doc.eaten&&doc.eaten[s.k]){ek+=o.kcal;ep+=o.p;ec+=Number(o.c)||0;ef+=Number(o.f)||0}});
  let xk=0,xp=0,xc=0,xf=0;(doc.extras||[]).forEach(x=>{xk+=Number(x.kcal)||0;xp+=Number(x.p)||0;xc+=Number(x.c)||0;xf+=Number(x.f)||0});
  return {pk:pk+xk,pp:pp+xp,ek:ek+xk,ep:ep+xp,ec:Math.round(ec+xc),ef:Math.round(ef+xf),xk,xp};
}
function macroTarget(d){const k=target(d);const f=Math.round(k*0.27/9);return {p:TARGET.protein,f,c:Math.max(50,Math.round((k-4*TARGET.protein-9*f)/4))}}
function target(d){const t=weekInfo(d).type;return t==='rest'?TARGET.rest:TARGET.gym}
function weightsSorted(){return weightsOf(PID)}
function sessionsSorted(){return Object.entries(S.sessions).map(([id,v])=>({id,...v})).filter(s=>s.date&&s.rid).sort((a,b)=>a.date<b.date?1:-1)}
function lastKg(key){
  for(const s of sessionsSorted()){if(s.date===TODAY||!s.ex)continue;const j=s.ex.findIndex(e=>e.key===key);if(j<0)continue;const sets=s.sets&&s.sets[j];
    if(sets){const best=sets.map(x=>parseFloat(x.kg)).filter(x=>x>0);if(best.length)return Math.max(...best)}}
  return null;
}
function quoteOfDay(){const q=ST.shared.quotes||[];if(!q.length)return '';let h=0;for(const c of TODAY+PID)h=(h*31+c.charCodeAt(0))>>>0;return q[h%q.length]}

// ---------- Entreno: borrador ----------
let curRid=null,draft=null,entView='sesion';
const lk=k=>'p_'+PID+'_'+k;
function todayPref(){const p=lsGet(lk('pref'),null);return p&&p.date===TODAY?p:{date:TODAY,len:'60',en:'normal'}}
function setPref(k,v){const p=todayPref();p[k]=v;lsSet(lk('pref'),p);if(draft&&draft.date===TODAY&&!Object.values(draft.sets||{}).flat().some(x=>x.done)){draft[k]=v;regen(draft);keepDraft()}}
function regen(d){
  if(!window.WDAYS[d.rid])return d;
  const g=genWorkout(d.rid,d.len,d.en,d.seed||0,d.date);const old={};(d.ex||[]).forEach((e,i)=>old[e.key]=d.sets&&d.sets[i]);
  d.ex=g.ex;d.min=g.min;d.extra=g.extra;d.sets={};
  g.ex.forEach((e,i)=>{let cur=(old[e.key]||[]).slice();while(cur.length<e.s)cur.push({kg:cur.length?cur[cur.length-1].kg:'',v:e.r,done:false});while(cur.length>e.s&&!cur[cur.length-1].done)cur.pop();d.sets[i]=cur});
  return d;
}
function loadDraft(rid){
  const saved=S.sessions[TODAY+'_'+rid];
  const local=lsGet(lk('draft'),null);
  if(local&&local.date===TODAY&&local.rid===rid&&!(saved&&saved.savedAt>=local.at)&&(local.ex||!WDAYS[rid]))return local;
  if(saved&&(saved.ex||saved.cardio))return clone({...saved,at:saved.savedAt||0});
  const pf=todayPref();
  const d={date:TODAY,rid,len:pf.len,en:pf.en,seed:0,sets:{},at:0,mod:(P.cardioMod||'bici')};
  return regen(d);
}
function keepDraft(){draft.at=Date.now();lsSet(lk('draft'),draft)}
const LENS=[['30','30 min','Lo esencial'],['60','60 min','Normal'],['90','90 min','Completo']];
const LENMAP={express:'30',normal:'60',completo:'90'};
const lenOf=l=>LENMAP[l]||(['30','60','90'].includes(String(l))?String(l):'60');
const ENERGY=[['baja','😮‍💨 Pocas','Máquinas guiadas'],['normal','🙂 Normales','Máquinas + mancuernas + barra'],['alta','🔥 Muchas','Barras, mancuernas y ejercicios exigentes']];
const LVL={M:'Máquina',X:'Mancuernas / polea',L:'Barra / libre'};

// ---------- Extras ----------
let extraText='',xName='',xKcal='',aiBusy=false,aiMsg='';
function addExtras(items){
  const doc=clone(dayDoc(TODAY));doc.date=TODAY;doc.meals ||= {};doc.eaten ||= {};
  doc.extras=(doc.extras||[]).concat(items.map(x=>({...(x.e?{e:String(x.e).slice(0,8)}:{}),n:String(x.n).slice(0,80),kcal:Math.max(0,Math.round(Number(x.kcal)||0)),p:Math.max(0,Math.round(Number(x.p)||0)),...(x.c!=null?{c:Math.round(Number(x.c)||0)}:{}),...(x.f!=null?{f:Math.round(Number(x.f)||0)}:{})})));
  save('days',TODAY,doc);
}
async function aiEstimate(){
  const text=extraText.trim();if(!text||aiBusy)return;
  aiBusy=true;aiMsg='';render();
  try{
    const res=await req('POST','/api/estimate',{text});
    if(res.error){aiMsg='No se pudo calcular ahora. Añádelo a mano o con los botones rápidos.'}
    else{const items=(res.items||[]).filter(x=>x&&x.n);
      if(!items.length)aiMsg='No he reconocido ninguna comida o bebida. Prueba a escribirlo de otra forma.';
      else{addExtras(items);extraText='';aiMsg='Añadido: '+items.map(x=>x.n+' ('+Math.round(x.kcal)+' kcal)').join(', ')}}
  }catch(e){aiMsg='Sin conexión. Añádelo a mano.'}
  aiBusy=false;render();
}
let snackEdit=false,fText='';
function foodPreview(){
  const r=fText.trim()?calcFood(fText):null;
  if(!fText.trim())return '<p class="note">Escribe qué y cuánto, y la app calcula las calorías. Ej.: «150 g de patatas fritas», «2 croquetas», «media pizza», «un tercio».</p>';
  if(!r)return `<p class="note">No lo encuentro en mi tabla de alimentos.${ST.ai?' Pulsa «Calcular con IA» o pon':' Pon'} las kcal a mano:</p><div class="row"><input id="fkcal" type="number" inputmode="numeric" min="0" placeholder="kcal" style="width:110px"><button class="btn sm" data-fadd="manual">Añadir a hoy</button><button class="btn ghost sm" data-fadd="manualbtn">+ Guardar como botón</button>${ST.ai?'<button class="btn ghost sm" data-fai="1">Calcular con IA</button>':''}</div>`;
  return `<div class="fprev"><span class="em">${r.e}</span><div style="min-width:0;flex:1"><b>${esc(r.n)}</b><div class="small muted">${esc(r.what)} · ≈ ${r.gr} g</div><div class="small num">P ${r.p} g · H ${r.c} g · G ${r.f} g</div></div><b class="kc num">${r.kcal}<small> kcal</small></b></div>
   <div class="row"><button class="btn sm" data-fadd="day">Añadir a hoy</button><button class="btn ghost sm" data-fadd="btn">+ Guardar como botón</button></div>
   <p class="note">Cálculo aproximado con valores medios (${r.per100} kcal por 100 g). Si no es lo que buscabas, escríbelo de otra forma.</p>`;
}
function extrasCard(){
  const doc=dayDoc(TODAY);const list=doc.extras||[];const t=totals(TODAY);
  const count={};list.forEach(x=>count[x.n]=(count[x.n]||0)+1);
  return `<section class="card"><div class="row between"><div class="eyebrow">Picoteo de hoy</div><div class="row" style="gap:6px">${list.length?`<span class="chip food num">+${t.xk} kcal</span>`:''}<button class="btn ghost sm" data-snackedit="1">${snackEdit?'✓ Hecho':'✏️ Editar'}</button></div></div>
  <p class="note">${snackEdit?'Toca ✕ para quitar un botón. Para añadir uno nuevo, escríbelo abajo y pulsa «Guardar como botón». '+(duo()?'Los botones son comunes para los dos.':''):'Toca lo que te hayas tomado fuera del plan. Mejor apuntarlo aproximado que no apuntarlo.'}</p>
  <div class="snacks ${snackEdit?'editing':''}">${QUICK().map((q,i)=>`<button class="snack" ${snackEdit?`data-qrm="${i}" aria-label="Quitar ${esc(q.n)}"`:`data-quick="${i}" aria-label="Añadir ${esc(q.n)}, ${q.kcal} kcal"`}>${snackEdit?'<span class="rm">✕</span>':count[q.n]?`<span class="cnt num">${count[q.n]}</span>`:''}<span class="em" aria-hidden="true">${esc(q.e||'🍽️')}</span><span class="nm">${esc(q.n)}</span><span class="kc num">${q.kcal} kcal</span></button>`).join('')}
   ${snackEdit?'<button class="snack add" data-focusfood="1"><span class="em">➕</span><span class="nm">Añadir</span></button>':''}</div>
  ${list.length&&!snackEdit?`<div class="row between"><span class="small muted">${list.length} cosa${list.length>1?'s':''} apuntada${list.length>1?'s':''}</span><button class="btn ghost sm" data-undo="1">↶ Deshacer la última</button></div>`:''}
  <div class="fbox"><label class="small" for="ftext">¿Algo que no está en los botones?</label><input id="ftext" type="text" autocomplete="off" value="${esc(fText)}" placeholder="Ej.: 150 g de patatas fritas">
   <div id="fprev">${foodPreview()}</div>${aiMsg?`<p class="note">${esc(aiMsg)}</p>`:''}</div>
  ${list.length?`<details><summary class="small">Ver lo apuntado hoy</summary><div class="log" style="margin-top:8px">${list.map((x,i)=>`<span>${x.e?esc(x.e)+' ':''}${esc(x.n)}</span><span class="small muted num">${x.kcal} kcal${x.p?' · '+x.p+' g':''}</span><button class="x" data-delextra="${i}" aria-label="Quitar ${esc(x.n)}">×</button>`).join('')}</div></details>`:''}
  </section>`;
}

// ---------- Vistas comunes ----------
let tab='hoy';
const TABS=['hoy','entreno','dieta','compra','progreso','ajustes','perfil','rutinas','platos','picoteo'];
function setTab(t){tab=TABS.includes(t)?t:'hoy';if(tab==='ajustes'){UPD=null;ADM=null}if(tab==='perfil')pf=null;if(tab==='rutinas'||tab==='platos'||tab==='picoteo')tpl=null;if(location.hash!=='#'+tab)history.replaceState(null,'','#'+tab);render();window.scrollTo(0,0)}
window.addEventListener('hashchange',()=>{if(joinToken())return location.reload();setTab(location.hash.slice(1))});
function topbar(){return `<div class="topbar"><span class="brand"><span class="logo" aria-hidden="true">SG</span>Plan SG</span><button class="who" data-tabgo="ajustes" aria-label="Ajustes"><span class="avatar sm">${esc((P.name||'?')[0].toUpperCase())}</span><span>${esc(P.name)}</span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button></div>`}
function ring(val,max,label,sub,cls){const pc=Math.max(0,Math.min(1,max?val/max:0));const R=42,C=2*Math.PI*R;
  return `<div class="ring ${cls||''}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${R}" class="trk"/><circle cx="50" cy="50" r="${R}" class="val" stroke-dasharray="${(C*pc).toFixed(1)} ${C.toFixed(1)}"/></svg><div class="rin"><b class="num">${label}</b><span>${sub}</span></div></div>`}
function statusNote(){
  const n=mine().length;
  if(n)return `<p class="note">Sin conexión: ${n} cambio${n>1?'s':''} pendiente${n>1?'s':''} de guardar. Se enviarán solos.</p>`;
  if(loadErr)return '<p class="note">No se pudo conectar con el servidor; los datos pueden no estar al día.</p>';
  return '';
}
function weekStrip(){
  const t=parseYmd(TODAY);const mon=new Date(t);mon.setDate(t.getDate()-dow(t));
  return '<div class="week">'+WEEK.map((w,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);const ds=ymd(d);
    const done=w.rid&&S.sessions[ds+'_'+w.rid];const r=w.rid&&ROUTINES()[w.rid];
    return `<div class="wd ${ds===TODAY?'today':''}"><b>${w.d}</b><span class="dot ${done?'done':(w.type!=='rest'?'gym':'')}"></span><span class="muted">${w.type==='gym'?esc(r.short.split(' ')[0]):w.type==='swim'?'Cardio':'Libre'}</span></div>`}).join('')+'</div>';
}
function bars(d){
  const t=totals(d),tg=target(d);const left=tg-t.ek;const mt=macroTarget(d);
  const mb=(l,v,g,cls)=>{const pc=Math.round(v/g*100);return `<div class="mbar"><div class="row between"><span class="small"><b>${l}</b></span><span class="small num"><b>${v}</b> / ${g} g · <span class="${pc>110?'bad':''}">${pc}%</span></span></div><div class="bar ${cls}"><i style="width:${Math.min(100,pc)}%"></i></div></div>`};
  return `<div class="ringrow">${ring(t.ek,tg,left>=0?left:'+'+(-left),left>=0?'kcal te quedan':'kcal de más',left<0?'over':'')}
   <div class="rstats">${mb('Proteína',t.ep,mt.p,'p')}${mb('Hidratos',t.ec,mt.c,'c')}${mb('Grasa',t.ef,mt.f,'f')}</div></div>
   <p class="note num">Llevas ${t.ek} de ${tg} kcal (${Math.round(t.ek/tg*100)}%). Cuenta lo que marcas como comido ✓ y el picoteo.</p>`;
}
function barsOld(d){
  const t=totals(d),tg=target(d);
  return `<div class="row between small"><span>Calorías comidas</span><span class="num"><b>${t.ek}</b> / ${tg} kcal</span></div>
  <div class="bar"><i style="width:${Math.min(100,t.ek/tg*100)}%"></i></div>
  <div class="row between small"><span>Proteína</span><span class="num"><b>${t.ep}</b> / ${TARGET.protein} g</span></div>
  <div class="bar p"><i style="width:${Math.min(100,t.ep/TARGET.protein*100)}%"></i></div>`;
}

// ---------- Hoy ----------
function viewHoy(){
  const w=weekInfo(TODAY);const r=w.rid&&ROUTINES()[w.rid];const doneS=w.rid&&S.sessions[TODAY+'_'+w.rid];
  const doc=dayDoc(TODAY);
  const kind=w.type==='gym'?'<span class="chip gym">Día de fuerza</span>':w.type==='swim'?'<span class="chip gym">Cardio suave</span>':'<span class="chip">Descanso</span>';
  const q=quoteOfDay();
  return `${topbar()}<div class="hero"><div><div class="eyebrow" style="color:inherit;opacity:.8">${esc(fmtDate(TODAY))}</div><h1>Hola, ${esc(P.name)} 👋</h1><p>${fmt1(currentWeight())} kg ahora · objetivo ${fmt1(PROFILE.goal)} kg</p>
   <div class="hstats"><span><b class="num">${leftKg()>0?fmt1(leftKg()):'✓'}</b>${leftKg()>0?'kg por llegar':'objetivo'}</span><span><b class="num">${streak()}</b>sem. de racha</span><span><b class="num">${sessionsSorted().length}</b>entrenos</span></div></div></div>
  ${q?`<section class="card"><div class="eyebrow">Frase del día</div><p class="quote">“${esc(q)}”</p></section>`:''}
  <div class="row between"><h2>Hoy</h2>${kind}</div>
  ${statusNote()}
  <section class="card"><div class="eyebrow">Entreno</div>
   ${r?(()=>{const pf=todayPref();const g=WDAYS[w.rid]?genWorkout(w.rid,pf.len,pf.en,0,TODAY):null;
     return `<h3>${esc(w.rid==='swim'?'Cardio':r.name)}</h3>
   ${doneS?`<div class="row"><span class="chip ok">Sesión guardada</span><button class="btn ghost" data-go="${w.rid}">Ver sesión</button></div>`
   :`<div class="small muted">¿Cuánto tiempo tienes?</div><div class="lens">${LENS.map(([k,l,h])=>`<button class="lenbtn ${pf.len===k?'main':''}" data-len="${k}"><b>${l}</b><span>${h}</span></button>`).join('')}</div>
     <div class="small muted">¿Cómo vas de ganas?</div><div class="lens">${ENERGY.map(([k,l])=>`<button class="lenbtn ${pf.en===k?'main':''}" data-energy="${k}"><b>${l}</b></button>`).join('')}</div>
     <p class="note">${g?`${g.ex.length} ejercicios · ~${g.min} min: ${esc(g.ex.slice(0,3).map(e=>e.n).join(', '))}…`:'Cardio de '+pf.len+' min: bici, natación, running…'}</p>
     <button class="btn" data-go="${w.rid}">Empezar entreno</button>`}`})()
   :`<h3>Día libre</h3><p class="muted small">Descansa o sal a caminar 30-45 min. Si te apetece, puedes hacer cualquier sesión desde Entreno.</p>`}
  </section>
  <section class="card"><div class="row between"><div class="eyebrow">Comidas de hoy</div><span class="chip food">${target(TODAY)} kcal objetivo</span></div>
   ${bars(TODAY)}
   <div class="cookq"><button class="cq ${doc.cook==='poco'||doc.cook==='nada'?'on':''}" data-cook="poco"><span>⚡</span><b>Comida exprés</b><small>Platos de 15 min o menos</small></button><button class="cq ${!doc.cook||doc.cook==='tiempo'?'on':''}" data-cook="tiempo"><span>👩‍🍳</span><b>Puedo cocinar</b><small>Platos más elaborados</small></button></div>
   ${MEALS.map(s=>{if(doc.skip&&doc.skip[s.k])return '';const o=chosen(TODAY,s);if(!o)return '';const on=!!(doc.eaten&&doc.eaten[s.k]);
     return `<div class="mealrow"><div style="min-width:0"><div class="small muted">${esc(s.label)}${o.t!=null?' · ⏱ '+o.t+' min':''}</div><div><b>${esc(o.n)}</b></div><div class="muted small num">${macroTxt(o)}</div>
      <details class="ing"><summary class="small">Ingredientes${o.d?' y preparación':''}</summary><ul>${(o.ing||[]).map(dietIng).map(i=>`<li><span>${esc(i[2])}</span><b class="num">${esc(qtyIng(i))}</b></li>`).join('')}</ul>${o.d?`<p class="note">👉 ${esc(o.d)}</p>`:''}</details></div>
      <button class="check" aria-pressed="${on}" aria-label="Marcar ${esc(s.label)} como comida" data-eat="${s.k}">✓</button></div>`}).join('')}
   <button class="btn ghost" data-tabgo="dieta">Ver menú de la semana</button>
  </section>
  ${extrasCard()}
  <section class="card"><div class="eyebrow">Peso</div>${weightForm()}</section>
  ${calendarCard()}`;
}
let calOff=0,calDay=null;
function calendarCard(){
  if(!calDay)calDay=TODAY;const R=ROUTINES();
  const dates=weekDates(calOff);const a=parseYmd(dates[0]),b=parseYmd(dates[6]);
  const lab=a.getMonth()===b.getMonth()?`${a.getDate()} – ${b.getDate()} de ${b.toLocaleDateString('es-ES',{month:'long'})}`:`${a.toLocaleDateString('es-ES',{day:'numeric',month:'short'})} – ${b.toLocaleDateString('es-ES',{day:'numeric',month:'short'})}`;
  const strip=dates.map(ds=>{const w=weekInfo(ds);const done=w.rid&&S.sessions[ds+'_'+w.rid];const any=Object.values(S.sessions).some(x=>x&&x.date===ds);
    return `<button class="wd ${ds===TODAY?'today':''} ${ds===calDay?'sel':''}" data-calday="${ds}"><b>${DAYN[dow(parseYmd(ds))][0]}</b><span class="num">${parseYmd(ds).getDate()}</span><span class="dot ${done||any?'done':(w.type!=='rest'?'gym':'')}"></span></button>`}).join('');
  const d=calDay;const w=weekInfo(d);const r=w.rid&&R[w.rid];const past=d<TODAY,isT=d===TODAY;
  const sess=Object.values(S.sessions).filter(x=>x&&x.date===d);
  const doc=S.days[d];const tt=totals(d);const wt=S.weights[d];
  const sessTxt=sess.map(x=>{const rr=R[x.rid];const sets=Object.entries(x.sets||{});const nd=sets.reduce((a,[,l])=>a+l.filter(y=>y.done).length,0);
    const det=x.cardio?`<li><span>${esc((CARDIO.mods.find(m=>m[0]===x.cardio.mod)||['',x.cardio.mod])[1])}</span><b class="num">${x.cardio.min} min${x.cardio.km?' · '+x.cardio.km+(x.cardio.mod==='natacion'?' m':' km'):''}</b></li>`:sets.map(([i,l])=>{const e=x.ex?x.ex[i]:rr&&rr.ex[i];if(!e)return '';const kg=Math.max(0,...l.map(y=>parseFloat(y.kg)||0));const dn=l.filter(y=>y.done).length;return `<li><span>${esc(e.n)}</span><b class="num">${dn} × ${esc(l[0]&&l[0].v)}${kg?' · '+fmt1(kg)+' kg':''}</b></li>`}).join('');
    return `<div class="calbox ok"><b>💪 ${esc(x.rid==='swim'?'Cardio':rr?rr.short:x.rid)}</b> <span class="small muted">${nd} series hechas${x.len?' · '+lenOf(x.len)+' min':''}</span><ul class="mini">${det}</ul></div>`}).join('');
  const plan=r?`${past&&!sess.length?'<div class="calbox bad">❌ No registraste el entreno: '+esc(r.short)+'</div>':''}${!past&&!sess.length?`<div class="calbox">🏋️ ${isT?'Hoy toca':'Toca'}: <b>${esc(r.short)}</b>${isT?` <button class="btn sm" data-go="${w.rid}">Empezar</button>`:''}</div>`:''}`:(!sess.length?`<div class="calbox">😌 ${w.type==='swim'?'Cardio suave':'Descanso'}</div>`:'');
  const meals=MEALS.map(sl=>{const dd=doc||{};if(dd.skip&&dd.skip[sl.k])return `<li><span>${esc(sl.label)}</span><span class="muted">No se hace</span></li>`;const o=chosen(d,sl);const ate=dd.eaten&&dd.eaten[sl.k];
    return `<li><span>${past||isT?(ate?'✅ ':'▫️ '):''}${esc(sl.label)}: ${esc(o.n)}</span><b class="num">${o.kcal}</b></li>`}).join('');
  const ex=(doc&&doc.extras)||[];
  return `<section class="card"><div class="row between"><div class="eyebrow">Calendario</div>${calOff||calDay!==TODAY?'<button class="btn ghost sm" data-calday="today">Hoy</button>':''}</div>
   <div class="row between"><button class="btn ghost sm" data-calweek="-1" aria-label="Semana anterior">‹</button><b class="small">${esc(lab)}</b><button class="btn ghost sm" data-calweek="1" aria-label="Semana siguiente">›</button></div>
   <div class="week">${strip}</div>
   <button class="btn ghost sm" data-tabgo="perfil" style="align-self:flex-start">✏️ Cambiar qué día entreno</button>
   <div class="calday"><h3>${esc(parseYmd(d).toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long'}))}${isT?' · hoy':''}</h3>
    ${sessTxt}${plan}
    ${past||isT?`<div class="calbox"><div class="row between"><b>🍽️ Comido</b><span class="num small">${tt.ek} / ${target(d)} kcal · ${tt.ep} g prot.</span></div></div>`:''}
    <ul class="mini">${meals}</ul>
    ${ex.length?`<div class="small"><b>Picoteo:</b> ${ex.map(x=>(x.e||'')+' '+esc(x.n)).join(', ')} <span class="muted num">(+${tt.xk} kcal)</span></div>`:''}
    ${wt?`<div class="small">⚖️ Peso: <b class="num">${fmt1(wt.kg)} kg</b></div>`:''}
    <button class="btn ghost sm" data-dietgo="${d}">Ver o cambiar el menú de ese día</button></div>
  </section>`;
}
function weightForm(){
  const has=S.weights[TODAY];
  return `<div class="row between"><div><span class="num" style="font-family:var(--display);font-size:30px;font-weight:700">${fmt1(currentWeight())} kg</span><div class="small muted">Objetivo ${fmt1(PROFILE.goal)} kg${leftKg()>0?' · faltan '+fmt1(leftKg())+' kg':' · ¡conseguido!'}</div></div></div>
  <form class="row" data-form="weight"><label class="small" for="wkg" style="flex:1 1 120px">Peso de hoy (kg)<input id="wkg" type="number" step="0.1" min="30" max="250" inputmode="decimal" value="${has?has.kg:''}" placeholder="${fmt1(currentWeight())}"></label><button class="btn" type="submit" style="align-self:flex-end">${has?'Actualizar':'Guardar'}</button></form>
  <p class="note">Pésate en ayunas, 1-2 veces por semana. Fíjate en la tendencia, no en un día suelto.</p>`;
}

// ---------- Entreno ----------
let weekOff=0;
function modeBox(open,len,en,min){
  const enL=ENERGY.find(x=>x[0]===en)||ENERGY[1];
  return `<details class="mode" ${open?'open':''}><summary><span>⏱ ${len} min · ${enL[1]}</span><span class="small">Cambiar</span></summary>
   <div class="small"><b>¿Cuánto tiempo tienes hoy?</b></div>
   <div class="seg" role="group" aria-label="Duración">${LENS.map(([k,l,h])=>`<button aria-pressed="${len===k}" data-len="${k}">${l} <span class="muted">${h}</span></button>`).join('')}</div>
   <div class="small"><b>¿Cómo vas de ganas?</b></div>
   <div class="seg" role="group" aria-label="Energía">${ENERGY.map(([k,l,h])=>`<button aria-pressed="${en===k}" data-energy="${k}">${l} <span class="muted">${h}</span></button>`).join('')}</div>
  </details>`;
}
function viewEntreno(){
  const seg=`<div class="seg" role="group" aria-label="Vista">${[['sesion','Sesión'],['semana','Semana'],['historial','Historial']].map(([k,l])=>`<button aria-pressed="${entView===k}" data-entview="${k}">${l}</button>`).join('')}</div>`;
  const head=`${topbar()}<div><div class="eyebrow">${esc(fmtDate(TODAY))}</div><h1>Entreno</h1></div>${seg}${statusNote()}`;
  if(entView==='semana')return head+viewSemana();
  if(entView==='historial')return head+historyCard(40);
  const R=ROUTINES();const planned=weekInfo(TODAY).rid;
  if(!curRid||!R[curRid])curRid=planned||Object.keys(R)[0];
  if(!curRid)return head+'<section class="card"><p>No hay rutinas.</p></section>';
  if(!draft||draft.rid!==curRid||draft.date!==TODAY)draft=loadDraft(curRid);
  const r=R[curRid];const saved=S.sessions[TODAY+'_'+curRid];
  const len=lenOf(draft.len),en=draft.en||'normal';
  const started=Object.values(draft.sets||{}).flat().some(x=>x.done)||(draft.cardio&&draft.cardio.done);
  const pick=`<div class="rpick" role="group" aria-label="Entreno">${Object.entries(R).map(([k,v])=>`<button class="${k===planned?'plan':''}" aria-pressed="${k===curRid}" data-rid="${k}">${k===planned?'<small>HOY TOCA</small>':''}${esc(k==='swim'?'Cardio':v.short)}</button>`).join('')}</div>
   ${planned&&curRid!==planned?`<p class="note">Hoy te tocaba <b>${esc(planned==='swim'?'Cardio':R[planned].short)}</b>, pero puedes hacer el que quieras.</p>`:!planned?'<p class="note">Hoy es día de descanso según tu plan, pero si te apetece elige cualquiera.</p>':''}`;
  if(!WDAYS[curRid]){ // Cardio
    const c=draft.cardio||{};const mod=c.mod||draft.mod||'bici';const pl=CARDIO.plan[en];
    return `${head}${pick}
    <section class="card"><div class="row between"><h2>Cardio</h2>${saved?'<span class="chip ok">Guardado</span>':''}</div>
     ${modeBox(!started,len,en)}
     <div class="small"><b>¿Qué vas a hacer?</b></div>
     <div class="modgrid">${CARDIO.mods.map(([k,l])=>`<button aria-pressed="${mod===k}" data-cmod="${k}">${l}</button>`).join('')}</div>
     <div class="calbox"><b>${esc(pl[0])} · ${len} min</b><p class="note" style="margin-top:4px">${esc(pl[1])}</p></div>
     <div class="row"><label class="small" style="flex:1">Minutos hechos<input type="number" inputmode="numeric" id="cmin" data-cf="min" value="${esc(c.min??len)}"></label><label class="small" style="flex:1">${mod==='natacion'?'Metros':'Km'} (opcional)<input type="number" inputmode="decimal" step="0.1" id="ckm" data-cf="km" value="${esc(c.km??'')}"></label></div>
     <button class="btn" data-save="session">Guardar cardio</button></section>`;
  }
  const ex=draft.ex||[];
  return `${head}${pick}
  <section class="card"><div class="row between"><h2>${esc(r.name)}</h2>${saved?'<span class="chip ok">Guardada</span>':''}</div>
  ${modeBox(!started,len,en)}
  <div class="row"><span class="chip gym num">⏱ ~${draft.min||len} min</span><span class="chip num">${ex.length} ejercicios</span><span class="chip num">${ex.reduce((a,e)=>a+e.s,0)} series</span>${started?'':'<button class="btn ghost sm" data-reroll="1">🔄 Otro entreno</button>'}</div>
  <p class="note">${en==='baja'?'Pocas ganas: máquinas guiadas, peso cómodo y sin complicaciones. Lo importante es ir.':en==='alta'?'Muchas ganas: barras, mancuernas y ejercicios exigentes. Los primeros, pesados y descansando 2 min.':'Ganas normales: mezcla de máquinas, mancuernas y barra.'} Los ejercicios cambian solos cada 2 semanas.${draft.extra?' Termina con <b>'+draft.extra+' min de cardio suave</b>.':''}</p>
  <p class="note">Empieza con 5-10 min de calentamiento suave. Apunta el peso de cada serie; la próxima vez verás lo que levantaste.</p>
  ${ex.map((e,i)=>{const L=WLIB[e.key]||[];const prev=e.t==='kg'?lastKg(e.key):null;const sets=(draft.sets[i]||[]);
    const unit=e.t==='time'?'Seg':'Reps';
    const hd=e.t==='kg'?'<span class="h">#</span><span class="h">Kg</span><span class="h">'+unit+'</span><span></span>':'<span class="h">#</span><span class="h">'+unit+'</span><span></span>';
    const steps=L[3]||[];
    return `<div class="ex"><button class="photo" data-photo="1" aria-label="Pausar o cambiar la foto"><img src="/ex/w-${e.key}-0.jpg" alt="${esc(e.n)}: posición inicial" loading="lazy"><img src="/ex/w-${e.key}-1.jpg" alt="${esc(e.n)}: posición final" loading="lazy"><span class="lbl">Inicio ⇄ final</span></button>
    <div style="display:flex;flex-direction:column;gap:4px"><div class="small muted">${esc(e.g)} · ${LVL[e.lvl]||''}</div><h3>${esc(e.n)}</h3>
    <div class="small muted">${esc(e.note)}</div>${prev?`<span class="chip num" style="align-self:flex-start">Última vez: ${fmt1(prev)} kg</span>`:''}</div>
    ${steps.length?`<details><summary class="small">Cómo se hace</summary><ol class="steps">${steps.map(x=>`<li>${esc(x)}</li>`).join('')}</ol></details>`:''}
    <div class="sets ${e.t==='kg'?'':'one'}">${hd}${sets.map((s,j)=>`<span class="num muted">${j+1}</span>${e.t==='kg'?`<input type="number" inputmode="decimal" step="0.5" min="0" id="kg-${i}-${j}" data-ex="${i}" data-set="${j}" data-f="kg" value="${esc(s.kg)}" placeholder="${prev?fmt1(prev):'kg'}" aria-label="Kg serie ${j+1}">`:''}<input type="number" inputmode="numeric" min="0" id="v-${i}-${j}" data-ex="${i}" data-set="${j}" data-f="v" value="${esc(s.v)}" aria-label="${unit} serie ${j+1}"><button class="check" aria-pressed="${!!s.done}" data-done="${i}-${j}" aria-label="Serie ${j+1} hecha">✓</button>`).join('')}</div></div>`}).join('')}
  <button class="btn" data-save="session">Guardar sesión</button>
  </section>`;
}
function historyCard(n=8){
  const list=sessionsSorted().slice(0,n);const R=ROUTINES();
  if(!list.length)return '<section class="card"><div class="eyebrow">Historial</div><p class="muted small">Aún no hay sesiones. Guarda tu primer entreno y aparecerá aquí.</p></section>';
  return `<section class="card"><div class="eyebrow">Historial</div><div class="log">${list.map(s=>{const r=R[s.rid];const sets=Object.values(s.sets||{}).flat();const nd=sets.filter(x=>x.done).length;
    const vol=sets.reduce((a,x)=>a+(parseFloat(x.kg)||0)*(parseFloat(x.v)||0)*(x.done?1:0),0);
    return `<span>${esc(r?r.short:s.rid)}<br><span class="small muted">${esc(fmtDate(s.date))}</span></span><span class="small muted num">${nd} series${vol?' · '+Math.round(vol).toLocaleString('es-ES')+' kg':''}</span><button class="x" data-delsession="${esc(s.id)}" aria-label="Borrar sesión">×</button>`}).join('')}</div></section>`;
}
function viewSemana(){
  const R=ROUTINES();
  const t=parseYmd(TODAY);const mon=new Date(t);mon.setDate(t.getDate()-dow(t)+weekOff*7);
  const days=WEEK.map((w,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);return {w,ds:ymd(d),d}});
  const sun=days[6].d;
  const label=mon.getMonth()===sun.getMonth()?`${mon.getDate()} – ${sun.getDate()} ${sun.toLocaleDateString('es-ES',{month:'long'})}`:`${mon.toLocaleDateString('es-ES',{day:'numeric',month:'short'})} – ${sun.toLocaleDateString('es-ES',{day:'numeric',month:'short'})}`;
  const planned=days.filter(x=>x.w.rid);
  const done=planned.filter(x=>S.sessions[x.ds+'_'+x.w.rid]);
  const left=planned.filter(x=>x.ds>=TODAY&&!S.sessions[x.ds+'_'+x.w.rid]);
  const rows=days.map(({w,ds,d})=>{
    const r=w.rid&&R[w.rid];const sess=w.rid&&S.sessions[ds+'_'+w.rid];const isT=ds===TODAY;const past=ds<TODAY;
    let st='';
    if(w.type==='rest')st='<span class="chip">Descanso</span>';
    else if(sess)st='<span class="chip ok">Hecho ✓</span>';
    else if(isT)st='<span class="chip gym">Hoy</span>';
    else if(past)st='<span class="chip" style="color:var(--bad)">No registrado</span>';
    else st='<span class="chip">Pendiente</span>';
    const doc=S.days[ds];const tt=doc?totals(ds):null;const wt=S.weights[ds];
    const meta=[tt&&tt.ek?`${tt.ek} / ${target(ds)} kcal`:'',wt?fmt1(wt.kg)+' kg':''].filter(Boolean).join(' · ');
    return `<div class="cal ${isT?'today':''}"><div class="cald"><b>${w.d}</b><span class="num">${d.getDate()}</span></div>
     <div style="min-width:0;flex:1"><div><b>${r?esc(r.short):'Descanso'}</b></div>
     <div class="small muted">${r?(w.rid==='swim'?'Bici, natación o running':'Fuerza · 30, 60 o 90 min'):'Camina o descansa'}${meta?' · '+meta:''}</div></div>
     <div class="calr">${st}${r&&!sess&&ds===TODAY?`<button class="btn ghost sm" data-go="${w.rid}">Abrir</button>`:''}</div></div>`}).join('');
  return `<div class="row between"><button class="btn ghost" data-week="-1" aria-label="Semana anterior">‹</button><b class="num">${label}</b><button class="btn ghost" data-week="1" aria-label="Semana siguiente">›</button></div>
  ${weekOff?'<button class="btn ghost sm" data-week="0">Volver a esta semana</button>':''}
  <section class="card"><div class="row between"><div class="eyebrow">Resumen</div><span class="chip gym num">${done.length} de ${planned.length} hechos</span></div>
   <p style="margin:0">${left.length?`Te quedan <b>${left.length}</b>: ${left.map(x=>esc(x.w.name)+' ('+esc(R[x.w.rid].short)+')').join(', ')}.`:(done.length===planned.length?'Semana completada. ¡Bien hecho!':'Nada pendiente.')}</p>
  </section>
  <section class="card" style="gap:0">${rows}</section>`;
}

// ---------- Dieta: menú semanal ----------
let dietDay=null;
function weekDates(off){const t=parseYmd(TODAY);const mon=new Date(t);mon.setDate(t.getDate()-dow(t)+off*7);return Array.from({length:7},(_,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);return ymd(d)})}
function viewDieta(){
  if(!dietDay)dietDay=TODAY;
  const off=Math.round((parseYmd(dietDay)-parseYmd(weekDates(0)[0]))/864e5/7-0.49);
  const dates=weekDates(Math.floor((parseYmd(dietDay)-parseYmd(weekDates(0)[0]))/(7*864e5)));
  const d=dietDay;const doc=dayDoc(d);const t=totals(d);const tg=target(d);
  const strip=`<div class="row between"><button class="btn ghost sm" data-dietweek="-7" aria-label="Semana anterior">‹</button><b class="small">${esc(fmtDate(dates[0]))} – ${esc(fmtDate(dates[6]))}</b><button class="btn ghost sm" data-dietweek="7" aria-label="Semana siguiente">›</button></div>
  <div class="week">${dates.map(ds=>{const w=weekInfo(ds);return `<button class="wd ${ds===TODAY?'today':''} ${ds===d?'sel':''}" data-dietday="${ds}"><b>${DAYN[dow(parseYmd(ds))][0]}</b><span class="num">${parseYmd(ds).getDate()}</span><span class="muted">${w.type==='rest'?'Descanso':w.type==='swim'?'Cardio':'Fuerza'}</span><span>${w.type==='rest'?'🌙':'💪'}</span></button>`}).join('')}</div>
  <button class="btn ghost sm" data-tabgo="perfil" style="align-self:flex-start">✏️ Cambiar qué día entreno</button>`;
  void off;
  return `${topbar()}<div><div class="eyebrow">Menú semanal</div><h1>Dieta</h1></div>
  ${statusNote()}
  ${strip}
  ${d===TODAY?extrasCard():''}
  <section class="card"><div class="row between"><div class="eyebrow">${esc(fmtDate(d))}${d===TODAY?' · hoy':''}</div><span class="chip food num">${t.pk} kcal · ${t.pp} g prot.</span></div>
   <div class="calbox ${weekInfo(d).type==='rest'?'':'ok'}">${weekInfo(d).type==='rest'?'🌙 <b>Día de descanso</b>: menos calorías y cena ligera.':'💪 <b>Día de '+(weekInfo(d).type==='swim'?'cardio':'fuerza ('+esc((ROUTINES()[weekInfo(d).rid]||{}).short||'')+')')+'</b>: entrenas por la tarde, así que toca más energía y una cena que sacie.'}</div>
   <p class="note">Objetivo de este día: <b>${tg} kcal</b> y <b>${TARGET.protein} g</b> de proteína. Elige un plato en cada comida; la lista de la compra se hace sola con lo que elijáis.</p>
   ${t.pk>tg+100?`<p class="note">Este menú se pasa ${t.pk-tg} kcal del objetivo. En días libres quita la media mañana o un vasito de arroz.</p>`:''}
   <div class="cook"><div class="small"><b>¿Tenéis tiempo para cocinar este día?</b></div>
    <div class="seg" role="group" aria-label="Tiempo para cocinar">${COOK.map(([k,l,h])=>`<button aria-pressed="${(doc.cook||'tiempo')===k}" data-cook="${k}">${l} <span class="muted">${h}</span></button>`).join('')}</div></div>
   <div class="row"><button class="btn ghost sm" data-copyday="${d}">Copiar este menú al resto de la semana</button></div>
   ${MEALS.map(s=>{const o=chosen(d,s);const on=!!(doc.eaten&&doc.eaten[s.k]);const skip=!!(doc.skip&&doc.skip[s.k]);
    return `<div class="slot"><div class="row between"><h3>${esc(s.label)}</h3><div class="row">${d===TODAY&&!skip?`<button class="check" aria-pressed="${on}" data-eat="${s.k}" aria-label="Marcar ${esc(s.label)} como comida">✓</button>`:''}<button class="btn ghost sm" data-skip="${s.k}">${skip?'Incluir':'Saltar'}</button></div></div>
    ${skip?'<p class="note">Esta comida no se hace este día (comes fuera, etc.). No cuenta en la compra.</p>':(()=>{const pool=poolOf(s,doc);const hid=s.opts.length-pool.length;const show=pool.includes(o)?pool:[o,...pool];
      const ty=dayKind(d);const ord=s.k==='cen'?[...show.filter(x=>x.dia===ty),...show.filter(x=>x.dia!==ty)]:show;
      return ord.map(x=>`<div class="opt" aria-pressed="${x.id===o.id}"><button class="optsel" data-meal="${s.k}" data-opt="${x.id}"><span class="row between" style="gap:6px"><b>${esc(x.n)}</b>${x.t!=null?`<span class="tm num">⏱ ${x.t?x.t+' min':'0 min'}</span>`:''}</span>${s.k==='cen'&&x.dia?`<span class="dtag ${x.dia}">${x.dia==='entreno'?'💪 Saciante · día de entreno':'🌙 Ligera · día de descanso'}</span>`:''}<span class="k num">${macroTxt(x)}</span></button>
        <details class="ing"><summary class="small">Ingredientes y cantidades</summary><ul>${(x.ing||[]).map(dietIng).map(i=>`<li><span>${esc(i[2])}</span><b class="num">${esc(qtyIng(i))}${esc(ingGrams(i))}</b></li>`).join('')}</ul>${x.d?`<p class="note">👉 ${esc(x.d)}</p>`:''}<p class="note">Cantidades para tu ración, en crudo. Pésalo con la báscula.</p></details></div>`).join('')+(hid?`<p class="note">${hid} plato${hid>1?'s':''} más necesita${hid>1?'n':''} más tiempo de cocina.</p>`:'')})()}</div>`}).join('')}
  </section>
  <section class="card"><div class="eyebrow">Tus objetivos</div>
   <div class="stats"><div class="stat"><span class="small muted">Días de entreno</span><b class="num">${TARGET.gym}</b><span class="small muted">kcal</span></div>
   <div class="stat"><span class="small muted">Días libres</span><b class="num">${TARGET.rest}</b><span class="small muted">kcal</span></div>
   <div class="stat"><span class="small muted">Proteína diaria</span><b class="num">${TARGET.protein}</b><span class="small muted">gramos</span></div>
   <div class="stat"><span class="small muted">Ritmo</span><b class="num">${PROFILE.rate?(PROFILE.dir>0?'+':'−')+fmt1(PROFILE.rate).replace(/,0$/,''):'0'}</b><span class="small muted">kg por semana</span></div></div>
   <p class="note">Calculado para ${fmt1(currentWeight())} kg, ${esc(P.height)} cm y ${esc(P.age)} años: mantenimiento aprox. ${TARGET.tdee.toLocaleString('es-ES')} kcal${PROFILE.dir<0?', con un déficit de unos 500':PROFILE.dir>0?', con un superávit de unos 250':''}. Se recalcula solo según tu peso. ${MEAL_F!==1?'Las cantidades de los platos están ajustadas a tu objetivo ('+Math.round(MEAL_F*100)+'% de la ración base). ':''}Las cifras son aproximadas.</p>
  </section>
  <section class="card"><div class="eyebrow">Claves</div>
   <ul class="small" style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px">
    <li>Bebe 2,5-3 litros de agua al día.</li>
    <li>Cocina proteína para 2-3 días de golpe (pollo, carne picada) y tira de vasitos de arroz y verduras congeladas.</li>
    <li>Si un día comes fuera, no compenses al día siguiente: vuelve al plan sin más.</li>
    <li>Si en 3 semanas el peso no baja, resta unas 150 kcal (por ejemplo, quita la media mañana).</li>
   </ul></section>`;
}

// ---------- Compra ----------
let shopWeekOff=0,shopWho=null;
const CATS={P:'Proteína y lácteos',H:'Hidratos y fruta',V:'Verdura',O:'Despensa y otros'};
// Días de la compra: los que marquéis en el mini calendario (compartido). Por defecto, lo que queda de esta semana.
function shopDates(){
  const sel=((ST.shared.shop||{}).days||[]).filter(d=>d>=TODAY).sort();
  return sel.length?sel:weekDates(0).filter(d=>d>=TODAY);
}
function setShopDays(list){const s=clone(ST.shared.shop||{checked:{},manual:[]});s.days=[...new Set(list)].filter(d=>d>=TODAY).sort();saveShared('shop',s);setTimeout(()=>mercaLoad(buildShop(),true),50)}
function shopCal(){
  const sel=new Set(shopDates());const wk=weekDates(shopWeekOff);const L=['L','M','X','J','V','S','D'];
  const f=d=>parseYmd(d).toLocaleDateString('es-ES',{day:'numeric',month:'short'});
  return `<div class="shopcal"><div class="row between"><button class="btn ghost sm" data-swk="-1" ${shopWeekOff<=0?'disabled':''} aria-label="Semana anterior">‹</button><b class="small">${shopWeekOff===0?'Esta semana':shopWeekOff===1?'Semana que viene':'Semana del '+f(wk[0])} <span class="muted">(${f(wk[0])} – ${f(wk[6])})</span></b><button class="btn ghost sm" data-swk="1" ${shopWeekOff>=3?'disabled':''} aria-label="Semana siguiente">›</button></div>
   <div class="sdays">${wk.map((d,i)=>{const past=d<TODAY;return `<button class="sday${sel.has(d)?' on':''}" data-sday="${d}" ${past?'disabled':''} aria-pressed="${sel.has(d)}"><span>${L[i]}</span><b>${parseYmd(d).getDate()}</b></button>`}).join('')}</div>
   <div class="row"><button class="btn ghost sm" data-sdq="all">Toda la semana</button><button class="btn ghost sm" data-sdq="lv">Lunes a viernes</button><button class="btn ghost sm" data-sdq="fin">Fin de semana</button><button class="btn ghost sm" data-sdq="none">Quitar esta semana</button></div></div>`;
}
// Ahorro: ingredientes caros → alternativas baratas con proteína parecida [nuevo, unidad, factor]
const LOWSWAP={'Salmón':['Merluza o bacalao congelado','g',1.1],'Gambas peladas congeladas':['Merluza o bacalao congelado','g',1],
 'Salmón ahumado':['Pechuga de pavo en lonchas','g',1],'Carne picada de vacuno 5%':['Pechuga de pollo','g',1],'Taquitos de pechuga de pavo':['Pechuga de pollo','g',1],
 'Jamón serrano':['Pechuga de pavo en lonchas','g',1.3],'Mozzarella light':['Queso fresco 0% tipo Burgos','g',1.3],'Queso parmesano':['Queso rallado','g',1],
 'Skyr natural':['Queso fresco batido 0%','g',1],'Hummus':['Garbanzos cocidos (bote)','g',1],'Vasitos de arroz basmati':['Arroz basmati','g',40],
 'Almendras':['Crema de cacahuete','g',1],'Nueces':['Crema de cacahuete','g',1],'Aguacate':['Aceite de oliva','g',0.15],'Muesli':['Copos de avena','g',1],
 'Frutos rojos congelados':['Fruta','ud',0.008],'Tortitas de arroz':['Pan integral','g',10],'Aceite de oliva virgen extra':['Aceite de oliva','g',0.92]};
// Extras que se pueden quitar si no llega el presupuesto (por orden)
const EXTRAS=['Miel','Mermelada sin azúcar','Picatostes','Salsa César light','Queso parmesano','Queso rallado','Leche de coco light','Frutos rojos congelados','Nueces','Almendras','Crema de cacahuete','Hummus','Salmón ahumado','Aguacate','Muesli','Tomate frito','Salsa de soja'];
let SHOPSW=new Set(lsGet('shopsw',[])||[]),DROPPED=new Set(lsGet('shopdrop',[])||[]);const ALLSW=new Set(Object.keys(LOWSWAP));
function swapIng(i,sw=SHOPSW){const s=sw.has(i[2])&&LOWSWAP[i[2]];if(!s)return i;const q=Number(i[0])*s[2];return [s[1]==='ud'?Math.max(0.5,Math.round(q*2)/2):Math.round(q),s[1],s[0],i[3],i[2]]}
function dietIng(i){if(DROPPED.has(i[2]))return [i[0],i[1],i[2]+' (quitado de la compra por presupuesto)',i[3]];const t=swapIng(i);return t===i?i:[t[0],t[1],t[2]+' (en vez de '+i[2]+', para ahorrar)',t[3]]}
function buildShop(){return buildShopWith(SHOPSW,DROPPED)}
function buildShopWith(sw,drop){
  const who=shopWho||ST.profiles.map(p=>p.id);
  const agg={};
  for(const p of ST.profiles){
    if(!who.includes(p.id))continue;
    const meals=mealsFor(p);
    for(const d of shopDates()){
      const doc=dayDocOf(p.id,d);
      for(const sl of meals){
        if(doc.skip&&doc.skip[sl.k])continue;
        const o=chosenIn(meals,doc,d,sl);if(!o)continue;
        for(const ing of o.ing||[]){if(drop.has(ing[2]))continue;const [q,u,n,c]=swapIng(ing,sw);const k=n+'|'+u;(agg[k] ||= {n,u,c:c||'O',q:0}).q+=Number(q)||0}
      }
    }
  }
  const rm=(ST.shared.shop||{}).removed||{};
  return Object.values(agg).filter(i=>!rm[i.n+'|'+i.u]).sort((a,b)=>a.n.localeCompare(b.n,'es'));
}
function qtyText(it){
  if(it.u==='g')return it.q>=1000?fmt1(it.q/1000).replace(/,0$/,'')+' kg':Math.round(it.q)+' g';
  if(it.u==='ml')return it.q>=1000?fmt1(it.q/1000).replace(/,0$/,'')+' l':Math.round(it.q)+' ml';
  return Math.ceil(it.q)+(it.u&&it.u!=='ud'?' '+it.u:'');
}
// ---------- Mercadona ----------
let MERC={status:null,key:'',items:{},busy:false,pick:null,res:{items:[]},resl:[],q:''};
const eur=n=>n==null?'':n.toLocaleString('es-ES',{style:'currency',currency:'EUR'});
let SHOPMODE=lsGet('shopmode','normal'),BUDGET=lsGet('budget',''),MANUAL=!!lsGet('shopmanual',false);
const hDot=h=>h==null?'':h>=75?'<span class="hd g" title="Sano">●</span>':h>=50?'<span class="hd y" title="Aceptable">●</span>':'<span class="hd r" title="Mejor evitar">●</span>';
// Unidades a comprar: las que calcula la app, o las que elijáis con − / +
function packsOf(x){const o=((ST.shared.shop||{}).packs||{})[x.n+'|'+x.u];return o!=null?o:(x.cost?x.cost.packs:x.prod?1:0)}
function eurOf(x){return x&&x.prod?round2(packsOf(x)*x.prod.price):0}
function round2(n){return Math.round(n*100)/100}
async function mercaLoad(_items,force){
  const base=buildShopWith(new Set(),new Set());
  const key=JSON.stringify(base.map(i=>[i.n,i.u,Math.round(i.q)]))+JSON.stringify(ST.shared.mercamap||{})+SHOPMODE+BUDGET;
  if(MERC.busy||(!force&&key===MERC.key))return;MERC.busy=true;MERC.key=key;
  const bud=Number(String(BUDGET).replace(',','.'))||0;
  const match=items=>items.length?req('POST','/api/merca/match',{items:items.map(i=>({n:i.n,u:i.u,q:i.q,gu:UD_G[i.n]||0})),mode:SHOPMODE,budget:bud}):Promise.resolve({items:[],total:0,fits:true});
  try{
    MERC.status=await req('GET','/api/merca/status');
    const present=new Set(base.map(i=>i.n));
    // 1) low cost: cambia todos los ingredientes caros. 2) compra normal con presupuesto: los cambia uno a uno (primero los más caros) hasta llegar. 3) si aún no llega, quita extras.
    let sw=SHOPMODE==='lowcost'?new Set(ALLSW):new Set(),drop=new Set();
    let m=await match(buildShopWith(sw,drop));
    if(bud&&m.total>bud&&SHOPMODE!=='lowcost'){
      const cost={};(m.items||[]).forEach(x=>{if(x.cost)cost[x.n]=(cost[x.n]||0)+x.cost.eur});
      const order=[...ALLSW].filter(n=>present.has(n)).sort((a,b)=>(cost[b]||0)-(cost[a]||0));
      for(const n of order){if(m.total<=bud)break;sw.add(n);m=await match(buildShopWith(sw,drop))}
    }
    if(bud&&m.total>bud){
      for(const n of EXTRAS){if(m.total<=bud)break;if(!present.has(n))continue;drop.add(n);m=await match(buildShopWith(sw,drop))}
    }
    SHOPSW=sw;DROPPED=drop;lsSet('shopsw',[...sw]);lsSet('shopdrop',[...drop]);
    MERC.swaps=[...sw].filter(n=>present.has(n)&&!drop.has(n)&&n!=='Aceite de oliva virgen extra').map(n=>[n,LOWSWAP[n][0]]);
    MERC.res=m.items?m:{items:[]};MERC.items={};(m.items||[]).forEach(x=>MERC.items[x.n+'|'+x.u]=x)}catch(e){}
  MERC.busy=false;if(tab==='compra'||tab==='dieta')render();
}
function mercaCard(items){
  const st=MERC.status;
  if(!st)return '<section class="card"><div class="eyebrow">🛒 Mercadona</div><p class="note">Cargando…</p></section>';
  const shop=ST.shared.shop||{checked:{}};const R=MERC.res||{};
  const rows=items.map(i=>MERC.items[i.n+'|'+i.u]).filter(Boolean);
  const man=(shop.manual||[]);const total=rows.reduce((a,x)=>a+eurOf(x),0)+man.reduce((a,m)=>a+manAll(m),0);const miss=rows.filter(x=>!x.prod);
  const left=rows.filter(x=>!shop.checked[x.n+'|'+x.u]).reduce((a,x)=>a+eurOf(x),0)+man.reduce((a,m)=>a+manEur(m),0);
  const when=st.at?new Date(st.at).toLocaleDateString('es-ES',{day:'numeric',month:'long'}):null;
  const bud=Number(String(BUDGET).replace(',','.'))||0;
  const imp=`<details><summary class="small">Catálogo de Mercadona</summary><p class="note" style="margin-top:6px">${st.total?`${st.total.toLocaleString('es-ES')} productos${st.source==='csv'&&isAdmin()?' (cargados desde vuestro archivo)':''}, del ${esc(when)}.`:'Aún no hay catálogo.'} ${isAdmin()?'Puedes cargar el archivo CSV del catálogo o descargarlo de la web.':'Los precios son orientativos.'}</p>
    ${isAdmin()?`<div class="row"><label class="btn ghost sm" style="cursor:pointer">📄 Cargar archivo CSV<input type="file" accept=".csv,text/csv" id="mcsv" hidden></label>${st.running?'<span class="note">Descargando…</span>':'<button class="btn ghost sm" data-mercasync="1">Descargar de la web</button>'}</div>`:''}</details>`;
  let body;
  if(!st.total)body=`<p class="note">${st.running?'Descargando el catálogo de Mercadona… tarda un par de minutos.':!isAdmin()?'Todavía no hay precios de Mercadona. Puedes usar la lista igualmente.':st.ok===false?'No se pudo descargar el catálogo ('+esc(st.err||'error')+'). Carga el archivo CSV:':'Carga el catálogo para ver precios y productos.'}</p>`;
  else body=`<div class="seg" role="group" aria-label="Tipo de compra"><button aria-pressed="${SHOPMODE==='normal'}" data-shopmode="normal">🥗 Compra normal <span class="muted">lo más sano</span></button><button aria-pressed="${SHOPMODE==='lowcost'}" data-shopmode="lowcost">💰 Low cost <span class="muted">lo más barato</span></button></div>
   <div class="row"><label class="small" for="budget" style="flex:1">Máximo que quiero gastar (€)<input id="budget" type="number" inputmode="decimal" min="0" step="1" placeholder="Sin límite" value="${esc(BUDGET)}"></label><button class="btn ghost sm" data-budget="1" style="align-self:flex-end">Ajustar</button></div>
   <div class="money"><div><span class="small muted">Esta compra</span><b class="num">~${eur(total)}</b></div><div><span class="small muted">Falta por comprar</span><b class="num">~${eur(left)}</b></div></div>
   ${bud?(R.fits?`<p class="note ok">✅ Entra en tu presupuesto de ${eur(bud)}${R.swapped?' (he cambiado '+R.swapped+' producto'+(R.swapped>1?'s':'')+' por otros más baratos)':''}.</p>`:`<p class="note bad">⚠️ Con ${eur(bud)} no llega: lo mínimo posible es ~${eur(total)}. Quita alguna comida en Dieta («Saltar») o sube el presupuesto.</p>`):''}
   ${(MERC.swaps||[]).length?`<div class="note"><b>💰 Cambios para ahorrar${SHOPMODE==='lowcost'?'':' (para llegar al presupuesto)'}:</b> ${MERC.swaps.map(([a,b])=>esc(a)+' → '+esc(b)).join(' · ')}. Ya salen así en Dieta.</div>`:''}
   ${DROPPED.size?`<div class="note bad"><b>Quitado para llegar al presupuesto:</b> ${[...DROPPED].map(esc).join(', ')}. Son extras: la dieta sigue cuadrando de forma aproximada.</div>`:''}
   <div class="row shopbtns"><button class="btn sm" data-copyshop="1">📋 Copiar lista</button><button class="btn sm" data-mercalist="1">🛒 Hacer la lista en Mercadona</button><button class="btn sm ${MANUAL?'':'ghost'}" data-shopmanual="1" aria-pressed="${MANUAL}">✅ Compra manual</button></div>
   ${MERC.showPrompt?`<div class="note ok"><b>Instrucciones copiadas.</b> En la pestaña de Mercadona que se ha abierto: 1) entra con tu cuenta, 2) abre Claude en Chrome (icono de la extensión), 3) pega el texto (mantén pulsado o Ctrl+V) y envíalo. Claude añadirá todo a la cesta, sin pagar.</div>`:''}
   ${MANUAL?'<p class="note">Compra manual: marca cada cosa según la metes en el carro.</p>':''}`;
  return `<section class="card"><div class="row between"><div class="eyebrow">🛒 Compra en Mercadona</div>${st.total?`<span class="chip food num">~${eur(total)}</span>`:''}</div>${body}${imp}</section>`;
}
function mercaPrompt(){
  const shop=ST.shared.shop||{checked:{},manual:[]};
  const rows=buildShop().filter(i=>!shop.checked[i.n+'|'+i.u]).map(i=>MERC.items[i.n+'|'+i.u]).filter(x=>x&&x.prod);
  const lines=rows.filter(x=>packsOf(x)>0).map(x=>`- ${packsOf(x)} × ${x.prod.n}${x.prod.url?' — '+x.prod.url:''}`);
  const other=(shop.manual||[]).filter(m=>!m.done&&!(m.prod&&m.packs===0)).map(m=>m.prod?`- ${m.packs==null?1:m.packs} × ${m.prod.n}${m.prod.url?' — '+m.prod.url:''}`:'- '+m.n+' (elige tú el producto más parecido)');
  return `Abre tienda.mercadona.es (ya tengo puesto mi código postal) y añade a mi cesta estos productos con estas cantidades. Si alguno no está disponible, elige el más parecido y avísame. No finalices la compra ni pagues: solo deja la cesta preparada.\n\n${lines.concat(other).join('\n')}`;
}
function newsCard(){
  const st=MERC.status;if(!st||!st.news||!st.news.length)return '';
  return `<section class="card"><div class="row between"><div class="eyebrow">✨ Novedades en Mercadona</div><span class="chip gym num">${st.news.length}${st.news.length>=80?'+':''}</span></div>
   <p class="note">Productos que no estaban el mes pasado.</p>
   <details><summary class="small">Ver novedades</summary><div class="mlist">${st.news.map(r=>`<div class="mres" style="cursor:default">${r.thumb?`<img src="${esc(r.thumb)}" alt="" loading="lazy">`:''}<span>${esc(r.n)}<br><span class="small muted">${esc(r.cat||'')} · ${eur(r.price)}</span></span></div>`).join('')}</div></details></section>`;
}
async function mercaSearch(){try{const r=await req('GET','/api/merca/search?q='+encodeURIComponent(MERC.q));MERC.resl=r.items||[]}catch(e){MERC.resl=[]}render()}
function viewCompra(){
  const shop=ST.shared.shop||{checked:{},manual:[]};const items=buildShop();const dates=shopDates();
  const who=shopWho||ST.profiles.map(p=>p.id);
  const groups=Object.keys(CATS).map(c=>[c,items.filter(i=>i.c===c)]).filter(([,l])=>l.length);
  const done=items.filter(i=>shop.checked[i.n+'|'+i.u]).length+(shop.manual||[]).filter(m=>m.done).length;
  const total=items.length+(shop.manual||[]).length;const rmN=Object.keys(shop.removed||{}).length;
  setTimeout(()=>mercaLoad(items),0);
  return `${topbar()}<div><div class="eyebrow">${duo()?'Lista compartida':'Tu lista'}</div><h1>Compra</h1></div>
  ${statusNote()}
  <section class="card">
   <div class="small muted">¿Para qué días es la compra? Toca los días para marcarlos o quitarlos.</div>
   ${shopCal()}
   <div class="seg" role="group" aria-label="Para quién">${ST.profiles.map(p=>`<button aria-pressed="${who.includes(p.id)}" data-shopwho="${p.id}">${esc(p.name)}</button>`).join('')}</div>
   <p class="note">Compra para <b>${dates.length} día${dates.length>1?'s':''}</b>: ${esc(dates.map(d=>parseYmd(d).toLocaleDateString('es-ES',{weekday:'short',day:'numeric'})).join(', '))}. Según el menú elegido en Dieta y las raciones de cada uno.</p>
   <p class="small muted"><span class="hd g">●</span> sano <span class="hd y">●</span> aceptable <span class="hd r">●</span> mejor evitar · <span class="revtag">Revisar</span> = elige tú el producto</p>
  </section>
  ${mercaCard(items)}
  ${MANUAL?`<div class="row between"><span class="chip ok num">${done} de ${total} en el carro</span><button class="btn ghost sm" data-clearshop="1">Desmarcar todo</button></div>`:''}
  ${groups.map(([c,list])=>`<section class="card"><div class="eyebrow">${CATS[c]}</div><div class="slist">${list.map(it=>shopRow(it,shop)).join('')}</div></section>`).join('')}
  ${rmN?`<p class="note center">${rmN} cosa${rmN>1?'s':''} quitada${rmN>1?'s':''} de la lista. <button class="btn ghost sm" data-unremove="1">Volver a ponerla${rmN>1?'s':''}</button></p>`:''}
  <section class="card"><div class="eyebrow">Otras cosas</div>
   ${(shop.manual||[]).length?`<div class="slist">${shop.manual.map((m,i)=>manualRow(m,i)).join('')}</div>`:'<p class="note">Añade aquí lo que no sale del menú: papel de cocina, café, detergente… y elige el producto de Mercadona.</p>'}
   <form class="row" data-form="manualshop"><input id="mshop" type="text" placeholder="Añadir cosa" style="flex:1 1 180px" aria-label="Añadir cosa a la lista"><button class="btn ghost" type="submit">Añadir</button></form>
   ${(shop.manual||[]).some(m=>m.done)?'<button class="btn ghost sm" data-cleardone="1">Quitar las ya compradas</button>':''}
  </section>
  ${newsCard()}`;
}
function shopRow(it,shop){
  const k=it.n+'|'+it.u;const on=!!shop.checked[k];const x=MERC.items[k];const p=x&&x.prod;
  const rev=x&&(x.review||!p);
  const thumb=p&&p.thumb?`<img class="sthumb" src="${esc(p.thumb)}" alt="" loading="lazy">`:`<span class="sthumb none">?</span>`;
  return `<div class="srow${on&&MANUAL?' done':''}${rev?' rev':''}">
   ${MANUAL?`<input type="checkbox" data-shop="${esc(k)}" ${on?'checked':''} aria-label="${esc(it.n)} en el carro">`:''}
   ${thumb}
   <div class="sname"><b>${esc(it.n)}</b> <span class="muted num">${qtyText(it)}</span>${rev?' <span class="revtag">Revisar</span>':''}
    <div class="small muted">${p?hDot(p.health)+' '+esc(p.n)+' · '+eur(p.price)+'/ud':(x?'Sin producto: pulsa Cambiar':'')}${x&&x.swapped?' · <b>más barato</b>':''}</div>
    ${p?`<div class="stepper"><button class="btn ghost sm" data-pk="${esc(k)}" data-d="-1" aria-label="Una unidad menos">−</button><b class="num">${packsOf(x)}</b><button class="btn ghost sm" data-pk="${esc(k)}" data-d="1" aria-label="Una unidad más">+</button><span class="small muted nowrap">${packsOf(x)===1?'unidad':'unidades'} = <b>${eur(eurOf(x))}</b></span></div>`:''}</div>
   <div class="sbtns"><button class="btn ghost sm" data-mpick="${esc(k)}">Cambiar</button><button class="btn ghost sm del" data-rmshop="${esc(k)}" aria-label="Eliminar ${esc(it.n)}">Eliminar</button></div>
  </div>${MERC.pick===k?pickPanel(x):''}`;
}
function manualRow(m,i){
  const k='m:'+i;const p=m.prod;const n=p?(m.packs==null?1:m.packs):0;
  return `<div class="srow${m.done&&MANUAL?' done':''}${p?'':' rev'}">
   ${MANUAL?`<input type="checkbox" data-manualdone="${i}" ${m.done?'checked':''} aria-label="${esc(m.n)} en el carro">`:''}
   ${p&&p.thumb?`<img class="sthumb" src="${esc(p.thumb)}" alt="" loading="lazy">`:'<span class="sthumb none">?</span>'}
   <div class="sname"><b>${esc(m.n)}</b>${p?'':' <span class="revtag">Revisar</span>'}
    <div class="small muted">${p?hDot(p.health)+' '+esc(p.n)+' · '+eur(p.price)+'/ud':'Sin producto: pulsa Cambiar para buscarlo'}</div>
    ${p?`<div class="stepper"><button class="btn ghost sm" data-mpk="${i}" data-d="-1" aria-label="Una unidad menos">−</button><b class="num">${n}</b><button class="btn ghost sm" data-mpk="${i}" data-d="1" aria-label="Una unidad más">+</button><span class="small muted nowrap">${n===1?'unidad':'unidades'} = <b>${eur(round2(n*p.price))}</b></span></div>`:''}</div>
   <div class="sbtns"><button class="btn ghost sm" data-mpick="${esc(k)}" data-mq="${esc(m.n)}">Cambiar</button><button class="btn ghost sm del" data-delmanual="${i}" aria-label="Eliminar ${esc(m.n)}">Eliminar</button></div>
  </div>${MERC.pick===k?pickPanel({manual:!!p}):''}`;
}
const manEur=m=>m.prod&&!m.done?round2((m.packs==null?1:m.packs)*m.prod.price):0;
const manAll=m=>m.prod?round2((m.packs==null?1:m.packs)*m.prod.price):0;
function pickPanel(x){
  return `<div class="mpick"><form class="row" data-form="msearch"><input id="mq" type="text" value="${esc(MERC.q)}" placeholder="Buscar en Mercadona" style="flex:1 1 160px"><button class="btn sm" type="submit">Buscar</button></form>
   ${MERC.resl.map(r=>`<button class="mres" data-mset="${esc(r.id)}">${r.thumb?`<img src="${esc(r.thumb)}" alt="" loading="lazy">`:''}<span>${hDot(r.health)} ${esc(r.n)}<br><span class="small muted">${esc(r.pack||'')} · ${eur(r.price)}${r.bulk?' ('+eur(r.bulk)+'/'+esc(r.ref)+')':''}${r.hnote?' · '+esc(r.hnote):''}</span></span></button>`).join('')}
   <div class="row"><button class="btn ghost sm" data-mset="none">No usar ninguno</button>${x&&x.manual?'<button class="btn ghost sm" data-mset="auto">Elegir automáticamente</button>':''}<button class="btn ghost sm" data-mpick="">Cerrar</button></div></div>`;
}
function shopText(){
  const shop=ST.shared.shop||{checked:{},manual:[]};const items=buildShop();let tot=0;
  const lines=[];for(const c of Object.keys(CATS)){const l=items.filter(i=>i.c===c&&!shop.checked[i.n+'|'+i.u]);if(l.length){lines.push('*'+CATS[c]+'*');l.forEach(i=>{const m=MERC.items[i.n+'|'+i.u];if(m&&m.prod&&!packsOf(m))return;tot+=eurOf(m);lines.push('- '+i.n+' ('+qtyText(i)+')'+(m&&m.prod?' → '+packsOf(m)+' × '+m.prod.n+' · '+eur(eurOf(m)):''))})}}
  const m=(shop.manual||[]).filter(x=>!x.done&&!(x.prod&&x.packs===0));if(m.length){lines.push('*Otras cosas*');m.forEach(x=>{tot+=manEur(x);lines.push('- '+x.n+(x.prod?' → '+(x.packs==null?1:x.packs)+' × '+x.prod.n+' · '+eur(manEur(x)):''))})}
  if(tot)lines.push('','Total aproximado: '+eur(tot));
  return lines.join('\n');
}

// ---------- Progreso ----------
function chartSvg(){
  const ws=weightsSorted();
  if(!ws.length)return '<p class="muted small">Registra tu peso para ver la gráfica.</p>';
  const W=340,H=180,L=36,R=12,T=12,B=26;
  const t0=parseYmd(ws[0].date).getTime(),t1=Math.max(parseYmd(ws[ws.length-1].date).getTime(),t0+14*864e5);
  const kgs=ws.map(w=>w.kg);let lo=Math.floor(Math.min(...kgs,PROFILE.goal)-1),hi=Math.ceil(Math.max(...kgs,PROFILE.goal)+1);
  const x=t=>L+(t-t0)/(t1-t0)*(W-L-R),y=k=>T+(hi-k)/(hi-lo)*(H-T-B);
  const step=hi-lo>8?2:1;let grid='';
  for(let k=Math.ceil(lo/step)*step;k<=hi;k+=step)grid+=`<line x1="${L}" x2="${W-R}" y1="${y(k)}" y2="${y(k)}" stroke="var(--line)" stroke-width="1"/><text x="${L-6}" y="${y(k)+4}" text-anchor="end" font-size="10" fill="var(--muted)">${k}</text>`;
  const pts=ws.map(w=>[x(parseYmd(w.date).getTime()),y(w.kg)]);
  const line=pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ');
  const area=pts.length>1?`<path d="${line} L${pts[pts.length-1][0]} ${H-B} L${pts[0][0]} ${H-B} Z" fill="var(--accent-soft)" opacity=".7"/>`:'';
  const last=pts[pts.length-1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución del peso">${grid}
  <line x1="${L}" x2="${W-R}" y1="${y(PROFILE.goal)}" y2="${y(PROFILE.goal)}" stroke="var(--good)" stroke-width="1.5" stroke-dasharray="5 4"/>
  <text x="${W-R}" y="${y(PROFILE.goal)-5}" text-anchor="end" font-size="10" fill="var(--good)">Objetivo ${PROFILE.goal} kg</text>
  ${area}<path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
  ${pts.map(p=>`<circle cx="${p[0]}" cy="${p[1]}" r="2.5" fill="var(--accent)"/>`).join('')}
  <circle cx="${last[0]}" cy="${last[1]}" r="5" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5"/>
  <text x="${L}" y="${H-8}" font-size="10" fill="var(--muted)">${esc(fmtDate(ws[0].date))}</text>
  <text x="${W-R}" y="${H-8}" text-anchor="end" font-size="10" fill="var(--muted)">${esc(fmtDate(ymd(new Date(t1))))}</text></svg>`;
}
function streak(){
  // semanas seguidas (hasta la pasada) cumpliendo todos los entrenos planificados
  let n=0;
  for(let off=-1;off>-60;off--){const ds=weekDates(off);const plan=ds.filter(d=>weekInfo(d).rid);if(!plan.length)break;
    if(plan.every(d=>S.sessions[d+'_'+weekInfo(d).rid]))n++;else break}
  return n;
}
function viewProgreso(){
  const ws=weightsSorted();const cur=currentWeight();const start=ws.length?ws[0].kg:PROFILE.start;
  const lost=PROFILE.dir>0?cur-start:start-cur;const left=leftKg();const weeks=PROFILE.rate?Math.ceil(left/PROFILE.rate):0;
  const eta=new Date();eta.setDate(eta.getDate()+weeks*7);
  const mon=weekDates(0)[0];
  const weekSessions=sessionsSorted().filter(s=>s.date>=mon).length;
  const total=sessionsSorted().length;const st=streak();
  return `${topbar()}<div><div class="eyebrow">Objetivo ${fmt1(PROFILE.goal)} kg</div><h1>Progreso</h1></div>
  ${statusNote()}
  <section class="card"><div class="stats">
   <div class="stat"><span class="small muted">Peso actual</span><b class="num">${fmt1(cur)}</b><span class="small muted">kg</span></div>
   <div class="stat"><span class="small muted">${PROFILE.dir>0?'Ganado':'Perdido'}</span><b class="num">${fmt1(Math.max(0,lost))}</b><span class="small muted">kg desde ${fmt1(start)}</span></div>
   <div class="stat"><span class="small muted">Te faltan</span><b class="num">${fmt1(left)}</b><span class="small muted">kg</span></div>
   <div class="stat"><span class="small muted">Llegada estimada</span><b class="num">${left>0&&PROFILE.rate?eta.toLocaleDateString('es-ES',{month:'short',year:'numeric'}):left>0?'—':'¡Conseguido!'}</b><span class="small muted">${left>0&&PROFILE.rate?'a '+fmt1(PROFILE.rate).replace(/,0$/,'')+' kg/semana':''}</span></div>
   <div class="stat"><span class="small muted">Entrenos totales</span><b class="num">${total}</b><span class="small muted">sesiones</span></div>
   <div class="stat"><span class="small muted">Racha</span><b class="num">${st}</b><span class="small muted">semana${st===1?'':'s'} completa${st===1?'':'s'} seguidas</span></div>
  </div>
  <div class="bar p"><i style="width:${Math.min(100,Math.max(0,(start===PROFILE.goal?1:(start-cur)/(start-PROFILE.goal))*100))}%"></i></div>
  </section>
  <section class="card"><div class="eyebrow">Peso</div>${chartSvg()}${weightForm()}
   ${ws.length?`<details><summary>Registros (${ws.length})</summary><div class="log" style="margin-top:8px">${ws.slice().reverse().map(w=>`<span>${esc(fmtDate(w.date))}</span><span class="num">${fmt1(w.kg)} kg</span><button class="x" data-delweight="${esc(w.date)}" aria-label="Borrar registro">×</button>`).join('')}</div></details>`:''}
  </section>
  <section class="card"><div class="row between"><div class="eyebrow">Entrenos esta semana</div><span class="chip gym num">${weekSessions} de ${WEEK.filter(w=>w.rid).length}</span></div>${weekStrip()}</section>
  ${historyCard()}`;
}

// ---------- Ajustes ----------
const REM_LABEL={motivacion:'Frase motivadora',entreno:'Recordatorio de entreno',peso:'Pesarse',agua:'Beber agua',comida:'Aviso de comida',custom:'Personalizado'};
function defaultReminders(){return [
  {id:uid(),type:'motivacion',time:'08:30',days:[],on:true},
  {id:uid(),type:'entreno',time:'17:30',days:[],on:true},
  {id:uid(),type:'peso',time:'08:00',days:[0,3],on:true},
  {id:uid(),type:'agua',time:'11:00',days:[],on:true},
  {id:uid(),type:'agua',time:'17:00',days:[],on:false},
  {id:uid(),type:'comida',slot:'com',time:'14:00',days:[],on:false},
  {id:uid(),type:'comida',slot:'cen',time:'21:00',days:[],on:false}]}
let pushState='?';
async function checkPush(){
  if(!('serviceWorker' in navigator)||!('PushManager' in window)){pushState='unsupported';return}
  try{const reg=await navigator.serviceWorker.ready;const sub=await reg.pushManager.getSubscription();
    pushState=Notification.permission==='denied'?'denied':sub?'on':'off';
    if(sub)req('POST','/api/push/subscribe',{profile:PID,sub:sub.toJSON()}).catch(()=>{});
  }catch(e){pushState='off'}
}
function b64ToU8(s){const p='='.repeat((4-s.length%4)%4);const b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0))}
async function enablePush(){
  try{
    const perm=await Notification.requestPermission();
    if(perm!=='granted'){pushState=perm==='denied'?'denied':'off';render();return toast('Sin permiso para notificaciones')}
    const reg=await navigator.serviceWorker.ready;
    let sub=await reg.pushManager.getSubscription();
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToU8(ST.vapid)});
    await req('POST','/api/push/subscribe',{profile:PID,sub:sub.toJSON()});
    pushState='on';render();toast('Notificaciones activadas en este móvil');
  }catch(e){console.error(e);toast('No se pudieron activar. ¿Abres la app desde HTTPS?')}
}
async function disablePush(){
  try{const reg=await navigator.serviceWorker.ready;const sub=await reg.pushManager.getSubscription();
    if(sub){await req('POST','/api/push/unsubscribe',{endpoint:sub.endpoint});await sub.unsubscribe()}
    pushState='off';render();toast('Notificaciones desactivadas en este móvil')}catch(e){toast('No se pudo desactivar')}
}
let UPD=null,updT=null;
async function loadUpdate(){try{UPD=await req('GET','/api/update')}catch(e){if(UPD)UPD.offline=true}if(tab==='ajustes')render();
  clearTimeout(updT);if(UPD&&(UPD.requested||(UPD.status&&UPD.status.state==='running')||UPD.offline))updT=setTimeout(loadUpdate,5000)}
function updateCard(){
  if(!UPD){setTimeout(loadUpdate,0);return '<section class="card"><div class="eyebrow">Actualizar la app</div><p class="note">Comprobando…</p></section>'}
  const st=UPD.status||{};const d=x=>x?new Date(x).toLocaleString('es-ES',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  const busy=UPD.requested||st.state==='running'||UPD.offline;
  let msg;
  if(!UPD.watcher&&!busy)msg='<p class="note">Falta activar el botón en el servidor (se hace una sola vez).</p>';
  else if(UPD.offline)msg='<p class="note">⏳ La app se está reiniciando con la versión nueva… espera un momento.</p>';
  else if(UPD.requested)msg='<p class="note">⏳ Pedido. Empieza en menos de un minuto…</p>';
  else if(st.state==='running')msg='<p class="note">⏳ Actualizando… tarda 1-2 minutos. No hace falta que esperes aquí.</p>';
  else if(st.state==='error')msg=`<p class="note" style="color:var(--bad)">❌ La última actualización falló (${esc(d(st.at))}). Prueba otra vez o avisa a Claude.</p><details><summary class="small">Ver detalle</summary><pre class="log2">${esc(st.log||'')}</pre></details>`;
  else if(UPD.available)msg=`<p class="note">🆕 Hay una versión nueva: <b>${esc(UPD.latest.msg)}</b></p>`;
  else if(!UPD.latest)msg=`<p class="note">Versión instalada${st.at?' el '+esc(d(st.at)):''}. Pulsa el botón para traer la última.</p>`;
  else msg=`<p class="note">✅ Tienes la última versión${st.at?' (actualizada el '+esc(d(st.at))+')':''}.</p>`;
  return `<section class="card"><div class="row between"><div class="eyebrow">Actualizar la app</div>${UPD.available&&!busy?'<span class="chip food">Nueva versión</span>':''}</div>${msg}
   ${UPD.watcher&&!busy?`<button class="btn ${UPD.available?'':'ghost'}" data-update="1">${UPD.available?'Actualizar ahora':'Buscar y actualizar'}</button>`:''}
   ${!busy?'':'<p class="note">Cuando termine, cierra la app y vuelve a abrirla para ver los cambios.</p>'}</section>`;
}
// Invitar amigos (solo el administrador): enlaces de un solo uso y cuentas creadas
let ADM=null,invLabel='';
const admDate=x=>new Date(x).toLocaleDateString('es-ES',{day:'numeric',month:'long'});
const linkOf=i=>`${location.origin}/#invitacion=${i.token}`;
async function admCall(method,path,body){try{ADM=await req(method,path,body);if(tab==='ajustes')render();return true}catch(e){if(!e.login){if(!ADM)ADM={err:true};if(tab==='ajustes')render();if(method!=='GET')toast('No se pudo hacer. Prueba otra vez.')}return false}}
function linkRow(i){return `<div class="invite"><div><b>${i.kind==='reset'?'🔑 Nueva contraseña':'🔗 '+esc(i.label||'Invitación')}</b><div class="small muted">Sirve una sola vez · caduca el ${esc(admDate(i.expires))}</div></div>
   <div class="row"><button class="btn sm" data-invcopy="${esc(i.token)}">Copiar enlace</button>${navigator.share?`<button class="btn ghost sm" data-invshare="${esc(i.token)}">Enviar</button>`:''}<button class="btn ghost sm del" data-invdel="${esc(i.token)}">Anular</button></div></div>`}
function adminCard(){
  if(!ADM)setTimeout(()=>{if(!ADM)admCall('GET','/api/admin/accounts')},0);
  const A=ADM&&ADM.accounts,inv=A?ADM.invites:[];
  return `<section class="card"><div class="eyebrow">Invitar amigos</div>
   <p class="note">Crea un enlace para cada amigo. Con él elige su usuario y contraseña y tiene su propio panel: no ve vuestros datos ni vosotros los suyos.</p>
   <form class="row" data-form="invite"><label class="small" for="invl" style="flex:1 1 160px">¿Para quién es?<input id="invl" type="text" maxlength="40" autocomplete="off" placeholder="Ej.: Marta" value="${esc(invLabel)}"></label><button class="btn" type="submit" style="align-self:flex-end">Crear enlace</button></form>
   ${inv.filter(i=>i.kind==='invite').map(linkRow).join('')}
   ${!ADM?'<p class="note">Cargando…</p>':!A?'<p class="note">No se pudo cargar la lista. Sal de Ajustes y vuelve a entrar.</p>':A.length?`<div class="eyebrow">Amigos con cuenta (${A.length})</div>${A.map(a=>`<div class="invite"><div><b>${esc(a.label||a.user)}</b><div class="small muted">Usuario: ${esc(a.user)} · desde el ${esc(admDate(a.created))}</div></div>
    ${inv.filter(i=>i.account===a.id).map(linkRow).join('')}
    <div class="row"><button class="btn ghost sm" data-accreset="${esc(a.id)}">Ha olvidado la contraseña</button><button class="btn ghost sm del" data-accdel="${esc(a.id)}">Dar de baja</button></div></div>`).join('')}`:'<p class="note">Todavía no se ha apuntado nadie.</p>'}
  </section>`;
}
function viewAjustes(){
  const rems=P.reminders||[];
  const isIOS=/iphone|ipad/i.test(navigator.userAgent);const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  const pushBox=pushState==='unsupported'?`<p class="note">${isIOS&&!standalone?'En iPhone, primero añade la app a la pantalla de inicio (Compartir → Añadir a pantalla de inicio) y ábrela desde ahí.':'Este navegador no admite notificaciones.'}</p>`
    :pushState==='denied'?'<p class="note">Has bloqueado las notificaciones. Actívalas en los ajustes del navegador para esta web.</p>'
    :pushState==='on'?'<div class="row"><span class="chip ok">Activadas en este móvil</span><button class="btn ghost sm" data-pushtest="1">Enviar prueba</button><button class="btn ghost sm" data-pushoff="1">Desactivar</button></div>'
    :'<button class="btn" data-pushon="1">Activar notificaciones en este móvil</button>';
  return `${topbar()}<div><div class="eyebrow">${esc(P.name)}</div><h1>Ajustes</h1></div>
  <section class="card"><div class="eyebrow">Mis datos y plan</div><p class="small muted" style="margin:0">${esc(P.age)} años · ${esc(P.height)} cm · objetivo ${fmt1(PROFILE.goal)} kg · ${WEEK.filter(w=>w.type==='gym').length} días de fuerza</p><button class="btn ghost" data-tabgo="perfil">Editar mis datos y días</button></section>
  <section class="card"><div class="eyebrow">Notificaciones</div>${pushBox}
   <p class="note">Cada persona activa las notificaciones en su propio móvil. Los recordatorios de abajo son solo tuyos.</p></section>
  <section class="card"><div class="row between"><div class="eyebrow">Mis recordatorios</div><button class="btn ghost sm" data-remadd="1">+ Añadir</button></div>
   ${rems.length?rems.map((r,i)=>`<div class="rem"><div style="display:flex;flex-direction:column;gap:6px;min-width:0">
     <div class="row"><b class="small">${esc(REM_LABEL[r.type]||r.type)}</b>${r.type==='comida'?`<select data-remslot="${i}" aria-label="Qué comida" style="width:auto">${BASE_MEALS().map(s=>`<option value="${s.k}" ${r.slot===s.k?'selected':''}>${esc(s.label)}</option>`).join('')}</select>`:''}</div>
     ${r.type==='custom'||r.type==='agua'?`<input type="text" data-remtext="${i}" value="${esc(r.text||'')}" placeholder="${r.type==='agua'?'Bebe un buen vaso de agua.':'Texto del aviso'}" aria-label="Texto">`:''}
     <div class="row"><input type="time" data-remtime="${i}" value="${esc(r.time)}" style="width:auto" aria-label="Hora"><div class="days7" role="group" aria-label="Días">${DAYN.map(([d],j)=>`<button aria-pressed="${!r.days||!r.days.length||r.days.includes(j)}" data-remday="${i}-${j}" aria-label="${DAYN[j][1]}">${d}</button>`).join('')}</div></div>
     <div class="row"><button class="x small" data-remdel="${i}" style="font-size:13px;padding:0">Eliminar</button></div>
    </div><button class="switch" aria-pressed="${!!r.on}" data-remon="${i}" aria-label="Activar"></button></div>`).join('')
   :'<p class="note">No tienes recordatorios.</p><button class="btn ghost" data-remdefaults="1">Añadir los recomendados</button>'}
   <p class="note">El de entreno no salta si ya has guardado la sesión de hoy, y el de pesarse no salta si ya te has pesado.</p>
  </section>
  <section class="card"><div class="eyebrow">Plantillas${duo()?' compartidas':''}</div>
   <p class="note">Los entrenos se generan solos según tiempo y ganas (y cambian cada 2 semanas). ${duo()?'Los platos y el picoteo son comunes para los dos.':'Los platos y el picoteo los puedes cambiar a tu gusto.'}</p>
   <div class="row"><button class="btn ghost" data-tabgo="platos">Editar platos</button><button class="btn ghost" data-tabgo="picoteo">Editar picoteo</button></div></section>
  ${isAdmin()?adminCard()+updateCard():''}
  <section class="card"><div class="eyebrow">Cuenta</div>
   ${ST.account?`<p class="small muted" style="margin:0">Usuario: <b>${esc(ST.account.user)}</b>${isAdmin()?' · administrador':''}</p>`:''}
   <div class="row"><button class="btn ghost" data-switch="1">${duo()?'Cambiar de persona':'Añadir otra persona'}</button><button class="btn ghost" data-logout="1">Cerrar sesión</button></div>
   <details><summary class="small">Cambiar la contraseña</summary><form class="col" data-form="pass" style="margin-top:10px">
    <label class="small" for="pw0">Contraseña actual<input id="pw0" type="password" autocomplete="current-password"></label>
    <label class="small" for="pw1">Nueva contraseña (mínimo 8 caracteres)<input id="pw1" type="password" autocomplete="new-password" minlength="8"></label>
    <label class="small" for="pw2">Repite la nueva<input id="pw2" type="password" autocomplete="new-password" minlength="8"></label>
    <button class="btn" type="submit">Cambiar contraseña</button>
    <p class="note">${duo()?'Es la misma para los dos. ':''}El usuario sigue siendo el mismo; en este móvil no tendrás que volver a entrar.</p></form></details></section>
  <button class="btn ghost" data-tabgo="hoy">Volver</button>`;
}

// ---------- Perfil (alta y edición) ----------
let pf=null,pfNew=false;
function pfInit(){
  pf=(!pfNew&&me())?clone(me()):{id:null,name:'',sex:'H',age:'',height:'',start:'',goal:'',days:4,schedule:DEF_SCHED[4].slice()};
  if(!pf.schedule||pf.schedule.length!==7)pf.schedule=DEF_SCHED[pf.days||4].slice();
}
function pfValid(){const n=k=>Number(String(pf[k]).replace(',','.'));
  return String(pf.name).trim()&&n('age')>=14&&n('age')<=90&&n('height')>=130&&n('height')<=220&&n('start')>=35&&n('start')<=250&&n('goal')>=35&&n('goal')<=250}
function schedOpts(){return [...Object.entries(ROUTINES()).map(([k,v])=>[k,v.short]),['rest','Descanso']]}
function viewPerfil(){
  if(!pf)pfInit();const first=!pf.id;
  const num=(id,label,val,ph,step)=>`<label class="small" for="pf-${id}">${label}<input id="pf-${id}" type="number" inputmode="decimal" step="${step||1}" value="${esc(val)}" placeholder="${ph}"></label>`;
  let prev='';
  if(pfValid()){const q={...pf,age:+pf.age,height:+pf.height,start:+String(pf.start).replace(',','.'),goal:+String(pf.goal).replace(',','.')};const t=calcTargets(q,q.start);
    prev=`<div class="stats"><div class="stat"><span class="small muted">Días de fuerza</span><b class="num">${t.gym}</b><span class="small muted">kcal</span></div><div class="stat"><span class="small muted">Días libres</span><b class="num">${t.rest}</b><span class="small muted">kcal</span></div><div class="stat"><span class="small muted">Proteína</span><b class="num">${t.protein}</b><span class="small muted">g al día</span></div><div class="stat"><span class="small muted">Ritmo</span><b class="num">${t.rate?(t.dir>0?'+':'−')+fmt1(t.rate).replace(/,0$/,''):'0'}</b><span class="small muted">kg por semana</span></div></div>`}
  return `${first?`<div class="hero"><div><div class="eyebrow" style="color:inherit;opacity:.8">Nueva persona</div><h1>Plan SG</h1><p>Entreno y dieta en un solo sitio. Cuéntame un poco de ti y te preparo tu plan.</p></div></div>`:'<div><div class="eyebrow">Ajustes</div><h1>Mis datos</h1></div>'}
  <form class="card" data-form="perfil">
   <label class="small" for="pf-name">Nombre<input id="pf-name" type="text" autocomplete="off" value="${esc(pf.name)}" placeholder="Nombre"></label>
   <div class="small">Sexo (para calcular las calorías)</div><div class="seg" role="group" aria-label="Sexo"><button type="button" aria-pressed="${pf.sex!=='M'}" data-pfsex="H">Hombre</button><button type="button" aria-pressed="${pf.sex==='M'}" data-pfsex="M">Mujer</button></div>
   <div class="pfgrid">${num('age','Edad',pf.age,'30')}${num('height','Altura (cm)',pf.height,'175')}${num('start',first?'Peso actual (kg)':'Peso inicial (kg)',pf.start,'80',0.1)}${num('goal','Peso objetivo (kg)',pf.goal,'75',0.1)}</div>
   <div class="small">Días de fuerza a la semana</div><div class="seg" role="group" aria-label="Días de fuerza"><button type="button" aria-pressed="${pf.days==3}" data-pfdays="3">3 días</button><button type="button" aria-pressed="${pf.days!=3}" data-pfdays="4">4 días</button></div>
   <details ${first?'':'open'}><summary class="small">Qué toca cada día (días de entreno y de descanso)</summary><div class="pfsched">${DAYN.map(([d,name],i)=>`<label class="small" for="pf-s${i}" style="flex-direction:row">${name}</label><select id="pf-s${i}" data-pfs="${i}">${schedOpts().map(([v,l])=>`<option value="${esc(v)}" ${pf.schedule[i]===v?'selected':''}>${esc(l)}</option>`).join('')}</select>`).join('')}</div></details>
   ${prev?`<div class="eyebrow">Tu plan</div>${prev}`:'<p class="note">Rellena tus datos y verás aquí tus calorías y proteína.</p>'}
   <button class="btn" type="submit" ${pfValid()?'':'disabled'}>${first?'Crear mi plan':'Guardar cambios'}</button>
  </form>
  ${first?(ST.profiles.length?'<button class="btn ghost" data-switch="1">Volver</button>':''):`<button class="btn ghost" data-tabgo="ajustes">Volver</button><button class="btn danger" data-delprofile="1">Borrar esta persona y todos sus datos</button>`}`;
}

// ---------- Plantillas: rutinas ----------
let tpl=null,tplSel=null;
function viewRutinas(){
  if(!tpl){tpl=clone(ROUTINES());tplSel=tplSel&&tpl[tplSel]?tplSel:Object.keys(tpl)[0]}
  const r=tpl[tplSel];
  const imgOpts=k=>Object.keys(POSES).map(x=>`<option value="${x}" ${x===k?'selected':''}>${esc(POSE_LABELS[x]||x)}</option>`).join('');
  const types=[['kg','Con peso (kg)'],['bw','Peso corporal (reps)'],['time','Por tiempo (seg)'],['cardio','Cardio (min)']];
  return `<div><div class="eyebrow">Plantillas</div><h1>Rutinas</h1></div>
  <div class="seg" role="group" aria-label="Rutina">${Object.entries(tpl).map(([k,v])=>`<button aria-pressed="${k===tplSel}" data-tplsel="${esc(k)}">${esc(v.short||'Sin nombre')}</button>`).join('')}<button data-tpladd="1">+ Nueva</button></div>
  ${r?`<section class="card">
   <label class="small">Nombre completo<input type="text" data-tp="name" value="${esc(r.name)}"></label>
   <div class="edrow"><label class="small">Nombre corto<input type="text" data-tp="short" value="${esc(r.short)}"></label><label class="small">Minutos aprox.<input type="number" data-tp="min" data-num="1" value="${esc(r.min)}"></label></div>
   ${r.ex.map((e,i)=>`<div class="edex"><div class="exh">${HAS_PHOTO(e.img)?`<img src="/ex/${e.img}-1.jpg" alt="" style="width:96px;height:64px;object-fit:cover;border-radius:10px">`:fig(e.img)}<div style="flex:1;display:flex;flex-direction:column;gap:6px;min-width:0">
     <input type="text" data-tp="ex.${i}.n" value="${esc(e.n)}" aria-label="Nombre del ejercicio">
     <select data-tp="ex.${i}.img" aria-label="Dibujo">${imgOpts(e.img)}</select></div></div>
     <div class="edrow"><label class="small">Tipo<select data-tp="ex.${i}.t">${types.map(([v,l])=>`<option value="${v}" ${e.t===v?'selected':''}>${l}</option>`).join('')}</select></label>
     <div class="edrow"><label class="small">Series<input type="number" min="1" max="10" data-tp="ex.${i}.s" data-num="1" value="${esc(e.s)}"></label><label class="small">${e.t==='time'?'Seg':e.t==='cardio'?'Min':'Reps'}<input type="number" min="1" data-tp="ex.${i}.r" data-num="1" value="${esc(e.r)}"></label></div></div>
     <label class="small">Notas<input type="text" data-tp="ex.${i}.note" value="${esc(e.note)}"></label>
     <div class="row"><button class="btn ghost sm" data-exmove="${i}|-1" ${i?'':'disabled'}>↑</button><button class="btn ghost sm" data-exmove="${i}|1" ${i<r.ex.length-1?'':'disabled'}>↓</button><button class="btn danger sm" data-exdel="${i}">Quitar</button></div></div>`).join('')}
   <button class="btn ghost" data-exadd="1">+ Añadir ejercicio</button>
   <button class="btn danger sm" data-tpldel="1" style="align-self:flex-start">Borrar esta rutina</button>
  </section>`:''}
  <div class="row"><button class="btn" data-tplsave="routines">Guardar rutinas</button><button class="btn ghost" data-tabgo="ajustes">Cancelar</button></div>
  <button class="btn ghost sm" data-tplreset="routines" style="align-self:flex-start">Restaurar las rutinas originales</button>
  <p class="note">Si cambias el número de series de un ejercicio, el cambio se verá en los entrenos que aún no hayas empezado hoy.</p>`;
}

// ---------- Plantillas: platos ----------
const ING_RE=/^\s*(\d+(?:[.,]\d+)?)\s*(kg|g|gr|ml|l|ud|uds|u)?\.?\s+(.+?)\s*$/i;
const CAT_RULES=[['P',/pollo|pavo|ternera|vacuno|cerdo|carne|salm[oó]n|merluza|bacalao|at[uú]n|gamba|huevo|clara|queso|yogur|leche|kefir|burger|jam[oó]n|lomo|pescado|marisco|tofu|prote/i],
 ['V',/ensalada|verdura|espinaca|tomate|champi|lechuga|pimiento|cebolla|calabac|br[oó]coli|zanahoria|pepino|jud[ií]a|wok|setas|ajo/i],
 ['H',/arroz|pasta|pan|avena|patata|pl[aá]tano|fruta|manzana|naranja|kiwi|pera|fresa|uva|quinoa|cusc|tortita|cereal|boniato|legumbre|garbanzo|lenteja/i]];
function guessCat(n){const known={};BASE_MEALS().forEach(s=>s.opts.forEach(o=>(o.ing||[]).forEach(i=>known[i[2].toLowerCase()]=i[3])));
  if(known[n.toLowerCase()])return known[n.toLowerCase()];for(const [c,re] of CAT_RULES)if(re.test(n))return c;return 'O'}
function parseIng(text){return text.split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{const m=ING_RE.exec(l);
  if(!m)return [1,'ud',l,guessCat(l)];let q=Number(m[1].replace(',','.')),u=(m[2]||'ud').toLowerCase();if(u==='gr')u='g';if(u==='kg'){q*=1000;u='g'}if(u==='l'){q*=1000;u='ml'}if(u==='uds'||u==='u')u='ud';
  const n=m[3].charAt(0).toUpperCase()+m[3].slice(1);return [q,u,n,guessCat(n)]})}
const ingLines=o=>(o.ing||[]).map(([q,u,n])=>`${q} ${u} ${n}`).join('\n');
let platoSlot=null;
function viewPlatos(){
  if(!tpl){tpl=clone(BASE_MEALS());platoSlot=platoSlot&&tpl.find(s=>s.k===platoSlot)?platoSlot:tpl[0]&&tpl[0].k}
  const si=tpl.findIndex(s=>s.k===platoSlot);const s=tpl[si];
  return `<div><div class="eyebrow">Plantillas</div><h1>Platos</h1></div>
  <div class="seg" role="group" aria-label="Comida">${tpl.map(x=>`<button aria-pressed="${x.k===platoSlot}" data-platoslot="${x.k}">${esc(x.label)}</button>`).join('')}</div>
  <p class="note">Escribe los ingredientes uno por línea, con cantidad para la ración base: «60 g copos de avena», «2 ud huevos». Cada persona recibe su ración ajustada a sus calorías.</p>
  ${s?s.opts.map((o,i)=>`<section class="card">
   <label class="small">Nombre del plato<input type="text" data-tp="${si}.opts.${i}.n" value="${esc(o.n)}"></label>
   <div class="edrow"><label class="small">Kcal (ración base)<input type="number" min="0" data-tp="${si}.opts.${i}.kcal" data-num="1" value="${esc(o.kcal)}"></label><label class="small">Proteína (g)<input type="number" min="0" data-tp="${si}.opts.${i}.p" data-num="1" value="${esc(o.p)}"></label></div>
   <div class="edrow3"><label class="small">Hidratos (g)<input type="number" min="0" data-tp="${si}.opts.${i}.c" data-num="1" value="${esc(o.c??'')}"></label><label class="small">Grasa (g)<input type="number" min="0" data-tp="${si}.opts.${i}.f" data-num="1" value="${esc(o.f??'')}"></label><label class="small">Minutos<input type="number" min="0" data-tp="${si}.opts.${i}.t" data-num="1" value="${esc(o.t??'')}"></label></div>
   <label class="small">Ingredientes<textarea data-ing="${si}.${i}">${esc(ingLines(o))}</textarea></label>
   <label class="small">Preparación (opcional)<input type="text" data-tp="${si}.opts.${i}.d" value="${esc(o.d||'')}"></label>
   <button class="btn danger sm" data-platodel="${si}.${i}" style="align-self:flex-start">Quitar plato</button>
  </section>`).join(''):''}
  <button class="btn ghost" data-platoadd="${si}">+ Añadir plato a ${esc(s?s.label:'')}</button>
  <div class="row"><button class="btn" data-tplsave="meals">Guardar platos</button><button class="btn ghost" data-tabgo="ajustes">Cancelar</button></div>
  <button class="btn ghost sm" data-tplreset="meals" style="align-self:flex-start">Restaurar los platos originales</button>`;
}
function viewPicoteo(){
  if(!tpl)tpl=clone(QUICK());
  return `<div><div class="eyebrow">Plantillas</div><h1>Picoteo</h1></div>
  <p class="note">${duo()?'Botones compartidos por los dos. ':''}Pon un emoji (desde el teclado del móvil), el nombre y las calorías aproximadas de una ración.</p>
  <section class="card">${tpl.map((q,i)=>`<div class="qrow"><input type="text" data-tp="${i}.e" value="${esc(q.e||'')}" aria-label="Emoji" class="qe"><input type="text" data-tp="${i}.n" value="${esc(q.n)}" aria-label="Nombre"><input type="number" min="0" data-tp="${i}.kcal" data-num="1" value="${esc(q.kcal)}" aria-label="Kcal"><div class="row" style="gap:4px"><button class="btn ghost sm" data-qmove="${i}|-1" ${i?'':'disabled'} aria-label="Subir">↑</button><button class="x" data-qdel="${i}" aria-label="Quitar ${esc(q.n)}">×</button></div></div>`).join('')}
   <button class="btn ghost" data-qadd="1">+ Añadir botón</button></section>
  <div class="row"><button class="btn" data-tplsave="quick">Guardar</button><button class="btn ghost" data-tabgo="ajustes">Cancelar</button></div>
  <button class="btn ghost sm" data-tplreset="quick" style="align-self:flex-start">Restaurar los botones originales</button>`;
}
function setPath(obj,path,val){const ks=path.split('.');let o=obj;for(let i=0;i<ks.length-1;i++)o=o[ks[i]];o[ks[ks.length-1]]=val}

// ---------- Login y elección de persona ----------
function viewLogin(){
  return `<form class="card login" data-form="login"><h1>Plan SG</h1><p class="muted small" style="margin:0">Entrenos, dieta y compra para casa.</p>
   <label class="small" for="lu">Usuario<input id="lu" type="text" autocomplete="username" autocapitalize="off"></label>
   <label class="small" for="lp">Contraseña<input id="lp" type="password" autocomplete="current-password"></label>
   <button class="btn" type="submit">Entrar</button><p class="note" id="lerr"></p></form>`;
}
// Enlace de invitación o de contraseña nueva: /#invitacion=…
const joinToken=()=>(/^#invitacion=([\w-]+)$/.exec(location.hash)||[])[1];
let JOIN=joinToken()?{token:joinToken()}:null;
async function joinLoad(){
  try{const r=await fetch('/api/invite/'+JOIN.token);const j=await r.json();if(r.ok)JOIN.info=j;else JOIN.err=j.error;
    const s=await fetch('/api/rev');JOIN.other=s.ok}
  catch(e){JOIN.err='No se pudo conectar. Comprueba la conexión y vuelve a abrir el enlace.'}
  render();
}
function viewJoin(){
  const i=JOIN.info;
  if(!i)return `<div class="card login"><h1>Plan SG</h1><p class="muted">${esc(JOIN.err||'Abriendo la invitación…')}</p>${JOIN.err?'<button class="btn ghost" data-joinexit="1">Ir a la app</button>':''}</div>`;
  const reset=i.kind==='reset';
  return `<form class="card login" data-form="join"><h1>Plan SG</h1>
   <p style="margin:0">${reset?'Elige tu nueva contraseña.':`<b>¡Hola${i.label?', '+esc(i.label):''}! 👋</b> Crea tu cuenta para tener tus entrenos, tu dieta y tu compra.`}</p>
   ${JOIN.other?'<p class="note">⚠️ En este dispositivo ya hay una sesión abierta. Si continúas, pasará a usar la cuenta de este enlace. <button type="button" class="btn ghost sm" data-joinexit="1">Seguir con la que tenía</button></p>':''}
   <label class="small" for="ju">Usuario<input id="ju" type="text" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="30" ${reset?`value="${esc(i.user)}" readonly`:'placeholder="Ej.: marta" required'}></label>
   <label class="small" for="jp">Contraseña (mínimo 8 caracteres)<input id="jp" type="password" autocomplete="new-password" minlength="8" required></label>
   <label class="small" for="jp2">Repite la contraseña<input id="jp2" type="password" autocomplete="new-password" minlength="8" required></label>
   <button class="btn" type="submit">${reset?'Guardar y entrar':'Crear mi cuenta'}</button><p class="note" id="jerr" role="alert" style="color:var(--bad)"></p>
   <p class="note">Guarda tu usuario y contraseña: puede que te los pida al abrir la app desde el icono.${reset?'':' Tus datos se guardan en el servidor de quien te invita; los demás usuarios no los ven.'}</p></form>`;
}
function viewPick(){
  return `<div><div class="eyebrow">Plan SG</div><h1>¿Quién eres?</h1></div>
  <div class="people">${ST.profiles.map(p=>`<button class="person" data-pick="${p.id}"><span class="avatar">${esc((p.name||'?')[0].toUpperCase())}</span>${esc(p.name)}</button>`).join('')}
  <button class="btn ghost" data-newprofile="1">+ Añadir persona</button></div>
  <p class="note">Este móvil recordará quién eres. Puedes cambiarlo en Ajustes.</p>`;
}

// ---------- Render ----------
function render(){
  const focus=document.activeElement&&document.activeElement.id;
  let html,showTabs=false;
  if(JOIN)html=viewJoin();
  else if(needLogin)html=viewLogin();
  else if(!ST)html=`<div class="card"><h1>Plan SG</h1><p class="muted">${loadErr?'No se pudo conectar con el servidor. Reintentando…':'Cargando…'}</p></div>`;
  else if(tab==='perfil'&&(pfNew||!ST.profiles.length)){html=viewPerfil()}
  else if(!ST.profiles.length){pfNew=true;html=viewPerfil()}
  else if(!me())html=viewPick();
  else{applyProfile();showTabs=!['perfil','rutinas','platos','picoteo'].includes(tab);
    html=tab==='entreno'?viewEntreno():tab==='dieta'?viewDieta():tab==='compra'?viewCompra():tab==='progreso'?viewProgreso():tab==='ajustes'?viewAjustes():tab==='perfil'?viewPerfil():tab==='rutinas'?viewRutinas():tab==='platos'?viewPlatos():tab==='picoteo'?viewPicoteo():viewHoy()}
  const keepOpen=[...document.querySelectorAll('details')].map(d=>d.open);
  $('#app').innerHTML=html;
  document.querySelectorAll('details').forEach((d,i)=>{if(keepOpen[i])d.open=true});
  $('#tabs').hidden=!showTabs;
  document.querySelectorAll('.tab').forEach(b=>b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false'));
  if(focus){const el=document.getElementById(focus);if(el&&el.tagName==='INPUT'){el.focus();try{const v=el.value;el.value='';el.value=v}catch(e){}}}
}
render.status=true;

// ---------- Eventos ----------
document.addEventListener('click',async e=>{
  const b=e.target.closest('button,input[type=checkbox]');if(!b)return;
  const D=b.dataset;
  if(D.photo){if(!b.classList.contains('still'))b.classList.add('still');else b.classList.toggle('end');b.querySelector('.lbl').textContent=b.classList.contains('end')?'Final':'Inicio';return}
  if(D.tab)return setTab(D.tab);
  if(D.tabgo)return setTab(D.tabgo);
  if(D.pick){PID=D.pick;lsSet('pid',PID);curRid=null;draft=null;checkPush().then(render);return setTab('hoy')}
  if(D.newprofile){pfNew=true;pf=null;tab='perfil';return render()}
  if(D.switch){PID=null;lsSet('pid',null);pfNew=false;pf=null;return render()}
  if(D.joinexit){history.replaceState(null,'','/');return location.reload()}
  if(D.invcopy||D.invshare){const i=ADM.invites.find(x=>x.token===(D.invcopy||D.invshare));if(!i)return;const url=linkOf(i);
    try{if(D.invshare)await navigator.share({text:(i.kind==='reset'?'Elige aquí tu nueva contraseña de Plan SG: ':'Te invito a Plan SG 💪 Crea tu cuenta aquí: ')+url});else{await navigator.clipboard.writeText(url);toast('Enlace copiado')}}
    catch(err){if(err.name!=='AbortError')toast('No se pudo copiar')}return}
  if(D.invdel){if(await admCall('DELETE','/api/admin/invites/'+D.invdel))toast('Enlace anulado');return}
  if(D.accreset){if(await admCall('POST','/api/admin/accounts/'+D.accreset+'/reset'))toast('Enlace creado: envíaselo');return}
  if(D.accdel){if(!D.armed){D.armed='1';b.textContent='Pulsa otra vez: se borran sus datos';return}if(await admCall('DELETE','/api/admin/accounts/'+D.accdel))toast('Cuenta dada de baja');return}
  if(D.logout){await fetch('/api/logout',{method:'POST'});needLogin=true;ST=null;localStorage.removeItem('cache');return render()}
  if(D.delprofile){if(!D.armed){D.armed='1';b.textContent='Pulsa otra vez para borrar definitivamente';return}
    const id=PID;ST.profiles=ST.profiles.filter(p=>p.id!==id);delete ST.docs[id];write('DELETE','/api/profiles/'+id);PID=null;lsSet('pid',null);pf=null;tab='hoy';return render()}
  if(D.pfsex){pf.sex=D.pfsex;return render()}
  if(D.pfdays){pf.days=Number(D.pfdays);pf.schedule=DEF_SCHED[pf.days].slice();return render()}
  if(D.entview){entView=D.entview;return render()}
  if(D.week!==undefined){weekOff=D.week==='0'?0:weekOff+Number(D.week);return render()}
  if(D.quick!==undefined){const q=QUICK()[D.quick];addExtras([q]);if(navigator.vibrate)navigator.vibrate(15);return toast((q.e?q.e+' ':'')+q.n+' · +'+q.kcal+' kcal')}
  if(D.calweek){calOff+=Number(D.calweek);const ds=weekDates(calOff);calDay=ds.includes(TODAY)?TODAY:ds[0];return render()}
  if(D.calday){if(D.calday==='today'){calOff=0;calDay=TODAY}else calDay=D.calday;return render()}
  if(D.dietgo){dietDay=D.dietgo;return setTab('dieta')}
  if(D.snackedit){snackEdit=!snackEdit;return render()}
  if(D.qrm!==undefined){const q=clone(QUICK());const x=q.splice(Number(D.qrm),1)[0];saveShared('quick',q);return toast('Botón quitado: '+x.n)}
  if(D.focusfood){const el=$('#ftext');if(el){el.focus();el.scrollIntoView({block:'center'})}return}
  if(D.fai){extraText=fText;await aiEstimate();if(!aiMsg.startsWith('No'))fText='';return render()}
  if(D.fadd){const r=calcFood(fText);let item;
    if(D.fadd==='manual'||D.fadd==='manualbtn'){const k=parseInt(($('#fkcal')||{}).value,10);if(!(k>=0))return toast('Pon las kcal');item={e:'🍽️',n:fText.trim().slice(0,40),kcal:k,p:0}}
    else{if(!r)return;item={e:r.e,n:(fText.trim().length<=28?fText.trim().charAt(0).toUpperCase()+fText.trim().slice(1):r.n),kcal:r.kcal,p:r.p,c:r.c,f:r.f}}
    if(D.fadd==='btn'||D.fadd==='manualbtn'){const q=clone(QUICK());q.push({e:item.e,n:item.n,kcal:item.kcal,p:item.p});saveShared('quick',q)}
    if(D.fadd==='day'||D.fadd==='manual'){addExtras([item]);toast((item.e||'')+' '+item.n+' · +'+item.kcal+' kcal')}else toast('Botón añadido: '+item.n);
    fText='';return render()}
  if(D.undo){const doc=clone(dayDoc(TODAY));const x=(doc.extras||[]).pop();if(!x)return;save('days',TODAY,doc);return toast('Quitado: '+x.n)}
  if(D.delextra!==undefined){const doc=clone(dayDoc(TODAY));doc.extras=(doc.extras||[]).filter((_,i)=>i!==Number(D.delextra));return save('days',TODAY,doc)}
  if(D.go){curRid=D.go;draft=null;entView='sesion';return setTab('entreno')}
  if(D.rid){curRid=D.rid;draft=null;return render()}
  if(D.eat){const doc=clone(dayDoc(TODAY));doc.date=TODAY;doc.eaten ||= {};doc.meals ||= {};doc.eaten[D.eat]=!doc.eaten[D.eat];return save('days',TODAY,doc)}
  if(D.cook){const d=tab==='dieta'?(dietDay||TODAY):TODAY;const doc=clone(dayDoc(d));doc.date=d;doc.meals ||= {};doc.eaten ||= {};doc.cook=D.cook;
    const meals=MEALS;for(const sl of meals){const id=doc.meals[sl.k];const o=sl.opts.find(x=>x.id===id);if(o&&!poolOf(sl,doc).includes(o))delete doc.meals[sl.k]}return save('days',d,doc)}
  if(D.meal){const d=tab==='dieta'?dietDay:TODAY;const doc=clone(dayDoc(d));doc.date=d;doc.meals ||= {};doc.eaten ||= {};doc.meals[D.meal]=D.opt;return save('days',d,doc)}
  if(D.skip){const d=dietDay;const doc=clone(dayDoc(d));doc.date=d;doc.meals ||= {};doc.skip ||= {};doc.skip[D.skip]=!doc.skip[D.skip];return save('days',d,doc)}
  if(D.dietday){dietDay=D.dietday;return render()}
  if(D.dietweek){dietDay=addDays(dietDay,Number(D.dietweek));return render()}
  if(D.copyday){const src=dayDoc(D.copyday);const meals={};MEALS.forEach(s=>meals[s.k]=chosen(D.copyday,s).id);
    const dates=weekDates(Math.floor((parseYmd(D.copyday)-parseYmd(weekDates(0)[0]))/(7*864e5))).filter(x=>x>D.copyday);
    dates.forEach(x=>{const doc=clone(dayDoc(x));doc.date=x;doc.meals={...meals};doc.skip=clone(src.skip||{});doc.eaten ||= {};save('days',x,doc)});
    return toast(dates.length?'Menú copiado a '+dates.length+' día'+(dates.length>1?'s':''):'Es el último día de la semana')}
  if(D.len||D.energy){const k=D.len?'len':'en',v=D.len||D.energy;
    if(tab==='entreno'&&draft){draft[k]=v;regen(draft);keepDraft();const p=todayPref();p[k]=v;lsSet(lk('pref'),p)}else setPref(k,v);return render()}
  if(D.reroll){draft.seed=(draft.seed||0)+1;regen(draft);keepDraft();toast('Nuevo entreno 💪');return render()}
  if(D.cmod){draft.cardio={...(draft.cardio||{}),mod:D.cmod};draft.mod=D.cmod;keepDraft();const p=clone(P);p.cardioMod=D.cmod;saveProfile(p);return}
  if(D.done){const [i,j]=D.done.split('-');const s=draft.sets[i][j];s.done=!s.done;keepDraft();return render()}
  if(D.save==='session'){const id=TODAY+'_'+curRid;let data;
    if(!WDAYS[curRid]){const c=draft.cardio||{};data={date:TODAY,rid:curRid,len:lenOf(draft.len),en:draft.en||'normal',cardio:{mod:c.mod||draft.mod||'bici',min:Number(c.min??lenOf(draft.len))||0,km:c.km?Number(String(c.km).replace(',','.')):null,done:true},sets:{},savedAt:Date.now()}}
    else data={date:TODAY,rid:curRid,len:lenOf(draft.len),en:draft.en||'normal',seed:draft.seed||0,ex:draft.ex,sets:draft.sets,savedAt:Date.now()};
    draft.at=data.savedAt;lsSet(lk('draft'),null);save('sessions',id,data);return toast('Sesión guardada. ¡Buen trabajo! 💪')}
  if(D.delsession){if(D.armed){remove('sessions',D.delsession);return toast('Sesión borrada')}
    D.armed='1';b.textContent='Borrar';b.style.color='var(--bad)';b.style.fontSize='13px';return}
  if(D.delweight){if(D.armed){remove('weights',D.delweight);return toast('Registro borrado')}
    D.armed='1';b.textContent='Borrar';b.style.color='var(--bad)';b.style.fontSize='13px';return}
  // Compra
  if(D.shopmode){SHOPMODE=D.shopmode;lsSet('shopmode',SHOPMODE);render();return mercaLoad(buildShop(),true)}
  if(D.budget){BUDGET=($('#budget')||{}).value||'';lsSet('budget',BUDGET);return mercaLoad(buildShop(),true)}
  if(D.mercalist){const t=mercaPrompt();try{await navigator.clipboard.writeText(t)}catch(err){}
    window.open('https://tienda.mercadona.es/','_blank','noopener');MERC.showPrompt=true;render();return toast('Instrucciones copiadas')}
  if(D.mercasync){try{MERC.status=await req('POST','/api/merca/sync')}catch(err){}render();const t=setInterval(async()=>{await mercaLoad(buildShop(),true);if(!MERC.status||!MERC.status.running)clearInterval(t)},8000);return}
  if(D.mpick!==undefined){MERC.pick=D.mpick||null;MERC.resl=[];MERC.q=D.mq||(D.mpick?D.mpick.split('|')[0]:'');render();if(MERC.pick)mercaSearch();return}
  if(D.mset&&MERC.pick&&MERC.pick.startsWith('m:')){const i=Number(MERC.pick.slice(2));const s=clone(ST.shared.shop);const it=s.manual[i];if(!it)return;
    if(D.mset==='none'||D.mset==='auto'){delete it.prod;delete it.packs}else{const r=MERC.resl.find(x=>String(x.id)===String(D.mset));if(r)it.prod={id:r.id,n:r.n,price:r.price,thumb:r.thumb,url:r.url,health:r.health};it.packs=it.packs||1}
    MERC.pick=null;return saveShared('shop',s)}
  if(D.mpk!==undefined){const s=clone(ST.shared.shop);const it=s.manual[Number(D.mpk)];if(!it)return;it.packs=Math.max(0,Math.min(99,(it.packs==null?1:it.packs)+Number(D.d)));return saveShared('shop',s)}
  if(D.mset){const m=clone(ST.shared.mercamap||{});const n=MERC.pick.split('|')[0];if(D.mset==='auto')delete m[n];else m[n]=D.mset;MERC.pick=null;saveShared('mercamap',m);return mercaLoad(buildShop(),true)}
  if(D.update){try{UPD=await req('POST','/api/update')}catch(err){return toast('Sin conexión')}render();toast('Actualización pedida');clearTimeout(updT);updT=setTimeout(loadUpdate,5000);return}
  if(D.swk){shopWeekOff=Math.max(0,Math.min(3,shopWeekOff+Number(D.swk)));return render()}
  if(D.sday){const cur=shopDates();const i=cur.indexOf(D.sday);if(i>=0)cur.splice(i,1);else cur.push(D.sday);if(!cur.length)return toast('Deja al menos un día');return setShopDays(cur)}
  if(D.sdq){const wk=weekDates(shopWeekOff);const pick=D.sdq==='all'?wk:D.sdq==='lv'?wk.slice(0,5):D.sdq==='fin'?wk.slice(5):[];
    const saved=((ST.shared.shop||{}).days||[]).filter(d=>d>=TODAY);const cur=saved.filter(d=>!wk.includes(d)).concat(pick.filter(d=>d>=TODAY));if(!cur.filter(d=>d>=TODAY).length)return toast('Deja al menos un día');return setShopDays(cur)}
  if(D.shopwho){const all=ST.profiles.map(p=>p.id);let w=shopWho||all.slice();w=w.includes(D.shopwho)?w.filter(x=>x!==D.shopwho):[...w,D.shopwho];shopWho=w.length?w:all;return render()}
  if(D.shop!==undefined){const s=clone(ST.shared.shop||{checked:{},manual:[]});s.checked ||= {};if(b.checked)s.checked[D.shop]=true;else delete s.checked[D.shop];return saveShared('shop',s)}
  if(D.manualdone!==undefined){const s=clone(ST.shared.shop);s.manual[D.manualdone].done=b.checked;return saveShared('shop',s)}
  if(D.delmanual!==undefined){const s=clone(ST.shared.shop);s.manual.splice(Number(D.delmanual),1);MERC.pick=null;return saveShared('shop',s)}
  if(D.cleardone){const s=clone(ST.shared.shop);s.manual=s.manual.filter(m=>!m.done);return saveShared('shop',s)}
  if(D.pk){const x=MERC.items[D.pk];if(!x)return;const s=clone(ST.shared.shop||{checked:{},manual:[]});s.packs ||= {};s.packs[D.pk]=Math.max(0,Math.min(99,packsOf(x)+Number(D.d)));saveShared('shop',s);return}
  if(D.shopmanual){MANUAL=!MANUAL;lsSet('shopmanual',MANUAL);return render()}
  if(D.rmshop){const s=clone(ST.shared.shop||{checked:{},manual:[]});s.removed ||= {};s.removed[D.rmshop]=true;if(MERC.pick===D.rmshop)MERC.pick=null;saveShared('shop',s);toast('Quitado de la lista');return mercaLoad(buildShop(),true)}
  if(D.unremove){const s=clone(ST.shared.shop||{checked:{},manual:[]});s.removed={};saveShared('shop',s);return mercaLoad(buildShop(),true)}
  if(D.clearshop){const s=clone(ST.shared.shop);s.checked={};(s.manual||[]).forEach(m=>m.done=false);return saveShared('shop',s)}
  if(D.copyshop){const t=shopText();try{if(navigator.share&&/android|iphone|ipad/i.test(navigator.userAgent))await navigator.share({text:t});else{await navigator.clipboard.writeText(t);toast('Lista copiada')}}catch(err){if(err.name!=='AbortError')toast('No se pudo copiar')}return}
  // Notificaciones y recordatorios
  if(D.pushon)return enablePush();
  if(D.pushoff)return disablePush();
  if(D.pushtest){try{const r=await req('POST','/api/push/test',{profile:PID});toast(r.sent?'Enviada. Debería llegarte en unos segundos.':'No hay ningún móvil suscrito')}catch(err){toast('No se pudo enviar')}return}
  if(D.remdefaults){const p=clone(P);p.reminders=defaultReminders();return saveProfile(p)}
  if(D.remadd){const p=clone(P);(p.reminders ||= []).push({id:uid(),type:'custom',time:'09:00',days:[],on:true,text:''});return saveProfile(p)}
  if(D.remon!==undefined){const p=clone(P);p.reminders[D.remon].on=!p.reminders[D.remon].on;return saveProfile(p)}
  if(D.remdel!==undefined){const p=clone(P);p.reminders.splice(Number(D.remdel),1);return saveProfile(p)}
  if(D.remday){const [i,j]=D.remday.split('-').map(Number);const p=clone(P);const r=p.reminders[i];let ds=r.days&&r.days.length?r.days.slice():[0,1,2,3,4,5,6];
    ds=ds.includes(j)?ds.filter(x=>x!==j):[...ds,j].sort();r.days=ds.length===7?[]:ds;if(!ds.length){r.days=[];r.on=false}return saveProfile(p)}
  // Plantillas
  if(D.tplsel){tplSel=D.tplsel;return render()}
  if(D.tpladd){const id='r'+uid();tpl[id]={name:'Nueva rutina',short:'Nueva',min:45,ex:[]};tplSel=id;return render()}
  if(D.tpldel){if(!D.armed){D.armed='1';b.textContent='Pulsa otra vez para borrarla';return}delete tpl[tplSel];tplSel=Object.keys(tpl)[0];return render()}
  if(D.exadd){tpl[tplSel].ex.push({img:'bench',n:'Nuevo ejercicio',s:3,r:10,t:'kg',note:''});return render()}
  if(D.exdel!==undefined){tpl[tplSel].ex.splice(Number(D.exdel),1);return render()}
  if(D.exmove){const [i,d]=D.exmove.split('|').map(Number);const ex=tpl[tplSel].ex;[ex[i],ex[i+d]]=[ex[i+d],ex[i]];return render()}
  if(D.qadd){tpl.push({e:'🍽️',n:'Nuevo',kcal:100,p:0});return render()}
  if(D.qdel!==undefined){tpl.splice(Number(D.qdel),1);return render()}
  if(D.qmove){const [i,d]=D.qmove.split('|').map(Number);[tpl[i],tpl[i+d]]=[tpl[i+d],tpl[i]];return render()}
  if(D.platoslot){platoSlot=D.platoslot;return render()}
  if(D.platoadd!==undefined){tpl[Number(D.platoadd)].opts.push({id:platoSlot+uid(),n:'Nuevo plato',kcal:400,p:25,c:40,f:12,t:10,ing:[]});return render()}
  if(D.platodel){const [si,i]=D.platodel.split('.').map(Number);if(tpl[si].opts.length<=1)return toast('Deja al menos un plato');tpl[si].opts.splice(i,1);return render()}
  if(D.tplsave){
    if(D.tplsave==='routines'){for(const r of Object.values(tpl))r.ex.forEach(x=>{x.s=Math.max(1,Math.min(10,x.s|0||1));x.r=Math.max(1,x.r|0||1)});
      if(!Object.keys(tpl).length)return toast('Deja al menos una rutina')}
    saveShared(D.tplsave,tpl);draft=null;tpl=null;toast('Guardado');return setTab('ajustes')}
  if(D.tplreset){if(!D.armed){D.armed='1';b.textContent='Pulsa otra vez para restaurar';return}
    try{await req('POST','/api/shared/'+D.tplreset+'/reset');await loadState();tpl=null;toast('Restaurado')}catch(err){toast('No se pudo restaurar')}return}
});
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id&&el.id.startsWith('pf-')&&pf&&el.dataset.pfs===undefined){const k=el.id.slice(3);const was=!!pfValid();pf[k]=el.value;if(!!pfValid()!==was||pfValid())softRender();return}
  if(el.id==='ftext'){fText=el.value;aiMsg='';const b=document.getElementById('fprev');if(b)b.innerHTML=foodPreview();return}
  if(el.id==='invl'){invLabel=el.value;return}
  if(el.id==='xtext'){extraText=el.value;return}
  if(el.id==='xname'){xName=el.value;return}
  if(el.id==='xkcal'){xKcal=el.value;return}
  if(el.dataset.tp!==undefined&&tpl){const v=el.dataset.num?Number(el.value):el.value;setPath(tab==='rutinas'?tpl[tplSel]:tpl,el.dataset.tp,v);return}
  if(el.dataset.ing!==undefined&&tpl){const [si,i]=el.dataset.ing.split('.').map(Number);tpl[si].opts[i].ing=parseIng(el.value);return}
  if(el.dataset.remtext!==undefined){clearTimeout(remT);const i=Number(el.dataset.remtext),v=el.value;remT=setTimeout(()=>{const p=clone(me());p.reminders[i].text=v;const idx=ST.profiles.findIndex(x=>x.id===p.id);ST.profiles[idx]=p;const {id,...rest}=p;write('PUT','/api/profiles/'+id,rest)},600);return}
  if(el.dataset.cf){draft.cardio={...(draft.cardio||{}),[el.dataset.cf]:el.value};keepDraft();return}
  if(el.dataset.ex===undefined)return;
  const s=draft.sets[el.dataset.ex][el.dataset.set];s[el.dataset.f]=el.value;keepDraft();
});
let remT=null;
document.addEventListener('change',e=>{const el=e.target;
  if(el.dataset.pfs!==undefined&&pf){pf.schedule[Number(el.dataset.pfs)]=el.value;return render()}
  if(el.dataset.tp!==undefined&&tpl&&el.tagName==='SELECT')return render();
  if(el.dataset.remtime!==undefined&&el.value){const p=clone(P);p.reminders[el.dataset.remtime].time=el.value;return saveProfile(p)}
  if(el.dataset.remslot!==undefined){const p=clone(P);p.reminders[el.dataset.remslot].slot=el.value;return saveProfile(p)}
  if(el.id==='mcsv'&&el.files&&el.files[0]){const f=el.files[0];toast('Cargando catálogo…');
    f.text().then(t=>fetch('/api/merca/import',{method:'POST',body:t,credentials:'same-origin',headers:{'Content-Type':'text/csv'}}))
     .then(async r=>{const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Error');toast('Catálogo cargado: '+(j.total||'')+' productos');return mercaLoad(buildShop(),true)})
     .catch(err=>toast('No se pudo cargar: '+err.message));}
});
let softT=null;function softRender(){clearTimeout(softT);softT=setTimeout(render,350)}
document.addEventListener('submit',async e=>{
  e.preventDefault();const f=e.target.dataset.form;
  if(f==='login'){const user=$('#lu').value,pass=$('#lp').value;
    try{const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user,pass})});
      if(r.ok){needLogin=false;await loadState();checkPush().then(render)}else{const j=await r.json().catch(()=>({}));$('#lerr').textContent=j.error||'No se pudo entrar'}}
    catch(err){$('#lerr').textContent='Sin conexión con el servidor'}return}
  if(f==='join'){const user=$('#ju').value,pass=$('#jp').value,er=$('#jerr');if(pass!==$('#jp2').value){er.textContent='Las dos contraseñas no coinciden';return}
    try{const r=await fetch('/api/invite/'+JOIN.token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user,pass})});const j=await r.json().catch(()=>({}));
      if(!r.ok){er.textContent=j.error||'No se pudo crear la cuenta';return}
      localStorage.removeItem('cache');history.replaceState(null,'','/');location.reload()}
    catch(err){er.textContent='Sin conexión con el servidor'}return}
  if(f==='invite'){const v=invLabel.trim();if(await admCall('POST','/api/admin/invites',{label:v})){invLabel='';render();toast('Enlace creado: cópialo y envíaselo')}return}
  if(f==='msearch'){MERC.q=$('#mq').value;return mercaSearch()}
  if(f==='ai')return aiEstimate();
  if(f==='pass'){const o=$('#pw0').value,a=$('#pw1').value,b2=$('#pw2').value;
    if(a.length<8)return toast('La nueva debe tener al menos 8 caracteres');if(a!==b2)return toast('Las dos contraseñas nuevas no coinciden');
    try{const r=await fetch('/api/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({old:o,new:a})});const j=await r.json().catch(()=>({}));
      if(r.ok){e.target.reset();e.target.closest('details').open=false;return toast('Contraseña cambiada ✓')}toast(j.error||'No se pudo cambiar')}catch(err){toast('Sin conexión')}return}
  if(f==='perfil'){if(!pfValid())return toast('Revisa los datos');
    const first=!pf.id;const num=k=>Math.round(Number(String(pf[k]).replace(',','.'))*10)/10;
    const id=pf.id||('p'+uid());
    const np={id,name:String(pf.name).trim().slice(0,40),sex:pf.sex==='M'?'M':'H',age:num('age'),height:num('height'),start:num('start'),goal:num('goal'),days:pf.days==3?3:4,schedule:pf.schedule.slice(),
      startDate:pf.startDate||TODAY,reminders:pf.reminders||defaultReminders()};
    saveProfile(np);PID=id;lsSet('pid',id);pfNew=false;
    if(first&&!Object.keys(docsOf(id).weights).length)save('weights',TODAY,{date:TODAY,kg:np.start});
    curRid=null;draft=null;pf=null;setTab('hoy');return toast(first?'¡Plan creado!':'Datos guardados')}
  if(f==='manual'){const k=parseInt(xKcal,10);if(!xName.trim()||!(k>=0))return toast('Escribe qué es y sus kcal');
    addExtras([{n:xName.trim(),kcal:k,p:0}]);xName='';xKcal='';return toast('Añadido')}
  if(f==='manualshop'){const v=$('#mshop').value.trim();if(!v)return;const s=clone(ST.shared.shop||{checked:{},manual:[]});(s.manual ||= []).push({n:v.slice(0,80),done:false});MERC.pick='m:'+(s.manual.length-1);MERC.q=v;MERC.resl=[];saveShared('shop',s);mercaSearch();return}
  if(f!=='weight')return;
  const v=parseFloat(String($('#wkg').value).replace(',','.'));
  if(!(v>30&&v<250))return toast('Escribe un peso válido, por ejemplo 92,5');
  save('weights',TODAY,{date:TODAY,kg:Math.round(v*10)/10});toast('Peso guardado');
});

// ---------- Arranque ----------
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
tab=TABS.includes(location.hash.slice(1))?location.hash.slice(1):'hoy';
if(!JOIN)ST=lsGet('cache',null);render();
if(JOIN)joinLoad();else loadState().then(()=>{if(PID)checkPush().then(render);flush()});
