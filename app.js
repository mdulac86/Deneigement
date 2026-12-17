'use strict';
const $=id=>document.getElementById(id), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=v=>v==null?'—':new Intl.NumberFormat('fr-CA',{maximumFractionDigits:1}).format(v);
const local=(v,opts={})=>v?new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',...opts}).format(new Date(v)):'Non publiée';
const dayLabel=v=>new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',weekday:'short',month:'short',day:'numeric'}).format(new Date(v+'T12:00:00-05:00'));
const dateOnly=v=>v?new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',day:'numeric',month:'short'}).format(new Date(v+'T12:00:00-05:00')):'—';
// Version équipe (equipe.html, <html data-mode="equipe">) : météo et statistiques seulement. Sortie et épandage : le jour, jamais l'heure;
// pas de routes, de pavage, d'excavation, d'érablière ni de motoneige (masqués par .owner-only dans style.css).
const EQ=document.documentElement.dataset.mode==='equipe';
if(EQ)document.addEventListener('DOMContentLoaded',()=>{const q=s=>document.querySelector(s),set=(s,h)=>{const e=q(s);if(e)e.innerHTML=h};
 set('#chantier .page-title h1','Météo<br>du sol.');set('#chantier .page-title p','Pluie, gel dans le sol et humidité du sol.');set('#chantier-panel .section-heading h2','Pluie et sol');
 const b=q('[data-tab="chantier"] span');if(b)b.textContent='Sol';document.title='Météo · Équipe Dulac'});
const EPAND_MIN=60;
const UI_KEY='deneigement-ui',UI_TTL=7200e3;
let hourlyAll=false;try{hourlyAll=sessionStorage.getItem('deneigement-hourly-all')==='1'}catch(_){}
let curTab=null,pendingRestore=null,uiScrolls={};
function readUI(){let best=null;for(const st of ['sessionStorage','localStorage']){try{const o=JSON.parse(window[st].getItem(UI_KEY));if(o&&Date.now()-o.t<UI_TTL&&(!best||o.t>best.t))best=o}catch(_){}}return best}
function saveUI(){if(pendingRestore)return;try{if(curTab)uiScrolls[curTab]=Math.round(window.scrollY);const o={t:Date.now(),tab:curTab,scrolls:uiScrolls,groups:[...document.querySelectorAll('[data-group]')].filter(g=>!g.hidden).map(g=>g.dataset.group)},j=JSON.stringify(o);for(const st of ['sessionStorage','localStorage']){try{window[st].setItem(UI_KEY,j)}catch(_){}}}catch(_){}}
let uiThrottle=0;window.addEventListener('scroll',()=>{if(uiThrottle)return;uiThrottle=setTimeout(()=>{uiThrottle=0;saveUI()},300)},{passive:true});
window.addEventListener('pagehide',saveUI);
function restoreScroll(y){const go=()=>window.scrollTo(0,y);requestAnimationFrame(go);setTimeout(go,350)}
function renderKeep(){
 const y=window.scrollY,first=pendingRestore;
 try{render()}finally{
  if(first){pendingRestore=null;try{for(const g of first.groups||[])if(document.querySelector('[data-group="'+g+'"]'))openGroup(g,false,false)}catch(_){}restoreScroll(first.y||0);setTimeout(saveUI,500)}
  else if(y>0)restoreScroll(y)}
}
let state=null,selected=0,map=null,timer=null,radarLayer=null,radarPicked=false,nowWx={temp:null,cond:''};
// Couche radar selon le temps qu'il fait : pluie si ECCC annonce de la pluie ou s'il fait +1 °C et plus, neige sinon.
function autoLayer(){const c=(nowWx.cond||'').toLowerCase(),t=nowWx.temp;
 return /pluie|averse|bruine|verglaç/.test(c)||(!/neige|flocon/.test(c)&&t!=null&&t>=1)?'RADAR_1KM_RRAI':/neige|flocon/.test(c)||(t!=null&&t<1)?'RADAR_1KM_RSNO':'RADAR_1KM_RRAI'}
const curLayer=()=>radarPicked&&radarLayer?radarLayer:autoLayer();
function working(s){return s.status==='ok'||(s.status==='stale'&&Date.now()-Date.parse(s.fetched_at)<24*3600000)}
function stale(s){return s.status!=='ok'||(s.issued_at?Date.now()-Date.parse(s.issued_at)>18*3600000:Date.now()-Date.parse(s.fetched_at)>(s.relay?7:8)*3600000)}
const ICONS={"ice": "<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M14 30h20a7 7 0 0 0 0-14 10 10 0 0 0-19-2 7 7 0 0 0-1 16z\" fill=\"#D4D4D8\"/><path d=\"M14 36l4 6M22 36l4 6M30 36l4 6\" stroke=\"#FF6B35\" stroke-width=\"2.5\" stroke-linecap=\"round\"/></svg>", "mix": "<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M14 30h20a7 7 0 0 0 0-14 10 10 0 0 0-19-2 7 7 0 0 0-1 16z\" fill=\"#D4D4D8\"/><g stroke=\"#7CC4F0\" stroke-width=\"2\" stroke-linecap=\"round\"><path d=\"M17 36v8M13.5 38l7 4M13.5 42l7-4\"/></g><path d=\"M30 37l-2.5 5a2.6 2.6 0 0 0 5 0z\" fill=\"#7CC4F0\"/></svg>", "snow": "<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M14 30h20a7 7 0 0 0 0-14 10 10 0 0 0-19-2 7 7 0 0 0-1 16z\" fill=\"#D4D4D8\"/><g stroke=\"#7CC4F0\" stroke-width=\"2\" stroke-linecap=\"round\"><path d=\"M16 36v8M12.5 38l7 4M12.5 42l7-4\"/></g><g stroke=\"#7CC4F0\" stroke-width=\"2\" stroke-linecap=\"round\"><path d=\"M31 36v8M27.5 38l7 4M27.5 42l7-4\"/></g></svg>", "rain": "<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M14 30h20a7 7 0 0 0 0-14 10 10 0 0 0-19-2 7 7 0 0 0-1 16z\" fill=\"#D4D4D8\"/><path d=\"M16 37l-2.5 5a2.6 2.6 0 0 0 5 0z\" fill=\"#7CC4F0\"/><path d=\"M24 39l-2.5 5a2.6 2.6 0 0 0 5 0z\" fill=\"#7CC4F0\"/><path d=\"M32 37l-2.5 5a2.6 2.6 0 0 0 5 0z\" fill=\"#7CC4F0\"/></svg>", "cloud": "<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><circle cx=\"16\" cy=\"17\" r=\"7\" fill=\"#FFB81C\"/><path d=\"M14 30h20a7 7 0 0 0 0-14 10 10 0 0 0-19-2 7 7 0 0 0-1 16z\" fill=\"#D4D4D8\"/></svg>", "sun": "<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><circle cx=\"24\" cy=\"24\" r=\"9\" fill=\"#FFB81C\"/><g stroke=\"#FFB81C\" stroke-width=\"3\" stroke-linecap=\"round\"><path d=\"M24 6v6M24 36v6M6 24h6M36 24h6M11 11l4 4M33 33l4 4M37 11l-4 4M15 33l-4 4\"/></g></svg>"};
function riskOf(text){const t=String(text||'').toLowerCase();return /vergla|grésil|freezing|ice pellet/.test(t)?'Verglas / grésil':(/neige/.test(t)&&/pluie/.test(t))||/mixte|sleet|rain\/snow/.test(t)?'Pluie / neige':/neige|flocon|snow|flurr/.test(t)?'Neige':/pluie|averse|bruine|rain|drizzle|shower/.test(t)?'Pluie':/dégag|ensoleill|soleil|sunny|clear/.test(t)?'Soleil':'Nuage'}
function symbol(types){if(types.includes('Soleil'))return ICONS.sun;let t=types.join(' ');return /Verglas/.test(t)?ICONS.ice:/Pluie \/ neige/.test(t)?ICONS.mix:/Neige/.test(t)?ICONS.snow:/Pluie/.test(t)?ICONS.rain:ICONS.cloud}
function displayQty(d){if(!d?.snow_cm)return '—';return d.snow_cm[0]===d.snow_cm[1]?n(d.snow_cm[0])+' cm':n(d.snow_cm[0])+'–'+n(d.snow_cm[1])+' cm'}
async function load(){
  $('refresh').disabled=true;
  try{
    const r=await fetch('data/weather.json',{cache:'no-store'});if(!r.ok)throw new Error('Données indisponibles');
    const j=await r.json();if(!Array.isArray(j.sources)||!j.climate)throw new Error('Format de données non reconnu');state=j;
    try{const s=await fetch('data/verification/scores.json',{cache:'no-store'});if(s.ok)j.scores=await s.json()}catch{}
    // Onglet Mon hiver : hiver dernier (relevés Climat Québec) et normale à pareille date (15 hivers récents).
    const yPrev=+(j.climate.start||'').slice(0,4)-1,get=u=>fetch(u,{cache:'no-store'}).then(x=>x.ok?x.json():null).catch(()=>null);
    [j.precedent,j.normale_date,j.operations]=await Promise.all([yPrev?get('data/season-'+yPrev+'.json'):null,get('data/normale-par-date.json'),get('data/operations.json')]);
    localStorage.setItem('deneigement-last-data',JSON.stringify(j));renderKeep();
  }catch(e){
    if(!state){try{state=JSON.parse(localStorage.getItem('deneigement-last-data'))}catch{}}
    if(state)renderKeep();
    $('error').hidden=false;$('error').textContent=state?'Connexion impossible. Dernières données conservées : '+local(state.updated_at)+'. Vérifie les sources avant une sortie.':'Impossible de charger la météo. Le robot doit effectuer sa première collecte. Réessaie ou consulte les sources officielles.';
    $('connection').textContent='Hors ligne';
  }finally{$('refresh').disabled=false}
}
function renderSeasonNotice(){
 const el=$('season-notice');if(!el)return;
 const p=state.saison_estimation?.perspectives;if(!p){el.hidden=true;return}
 const month=Number(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',month:'numeric'}).format(new Date()));
 const summer=month>=5&&month<=10,x=summer?p.ete:p.hiver;
 if(!x){el.hidden=true;return}el.hidden=false;
 const fresh=x.date&&Date.now()-Date.parse(x.date+'T00:00:00-05:00')<7*86400000;
 el.innerHTML='<details class="season-chip"><summary><b>'+esc(x.titre)+'</b><span class="tag '+(fresh?'amber':'')+'">'+(fresh?'Nouvelle prévision':x.date?dateOnly(x.date):'À venir')+'</span></summary><p>'+esc(x.resume)+'</p><p>'+esc(x.impact)+'</p>'+(x.sources||[]).map(q=>'<a href="'+esc(q.url)+'" target="_blank" rel="noopener">'+esc(q.nom)+' ↗</a>').join(' · ')+'</details>';
}

function render(){
  const age=(Date.now()-Date.parse(state.updated_at))/3600000;
  const maxAge=state.tempete?.active?3:8;
  $('error').hidden=age<=maxAge;
  if(age>maxAge)$('error').textContent='Données anciennes : dernière collecte le '+local(state.updated_at)+'. Le robot semble en retard; consulte les bulletins originaux.';
  $('connection').textContent=age>maxAge?'À actualiser':'Données à jour';$('connection').className='tag '+(age>maxAge?'amber':'green');
  $('asof').textContent='POSTE MÉTÉO · COLLECTE DU '+local(state.updated_at).toUpperCase()+' HNE/HAE';
  const active=state.sources.filter(s=>!stale(s)),models=(state.models||[]).filter(m=>m.status==='ok');$('source-count').textContent=active.length+models.length;$('source-count-note').textContent=active.length+' sites et bulletins + '+models.length+' modèles à jour';
  const c=state.climate; $('season-total').textContent=n(c.total_cm)+(c.total_cm!=null?' cm':'');$('winter-total').textContent=$('season-total').textContent;
  const lag=c.last_date?Math.floor((Date.now()-Date.parse(c.last_date+'T12:00:00-05:00'))/86400000):null;
  $('season-lag').textContent=c.last_date?'Publié jusqu’au '+dateOnly(c.last_date):'Relevés non disponibles';
  $('winter-last').textContent=dateOnly(c.last_date);$('winter-delay').textContent=lag==null?'En attente de publication':'Décalage d’environ '+lag+' jour'+(lag>1?'s':'');
  $('winter-missing').textContent=c.missing_days;$('winter-label').textContent='Hiver '+c.season+' · station Saint-Prosper 7027660';$('climate-note').textContent=c.note;$('climate-link').href=c.url;
  selected=Math.min(selected,Math.max(0,state.consensus.length-1));
  const horizon=state.consensus.filter(d=>d.high_mean!=null||d.low_mean!=null||d.sources?.length||d.model_snow).length;
  const dayTab=document.querySelector('.sub-tabs [data-open="jours"]');if(dayTab)dayTab.textContent=(horizon||state.consensus.length)+' jours';
  const next=state.consensus.slice(0,3);const ice=next.some(d=>d.risks.includes('Verglas / grésil')),mixed=next.some(d=>d.risks.includes('Pluie / neige')),snow=next.some(d=>d.risks.includes('Neige'));
  const hasOfficial=state.official_alerts?.items?.length>0;
  const S=state.plan_config?.seuil_cm||2,threshold=next.some(d=>d.snow.max_cm>=S);
  const title=hasOfficial?'Une alerte officielle vise le secteur.':ice?'Verglas ou grésil à surveiller.':mixed?'Épisode de pluie et neige à surveiller.':threshold?'Le seuil de '+S+' cm est dans la fourchette.':snow?'De la neige figure aux prévisions.':'Pas de risque hivernal identifié dans les sources disponibles.';
  const label=hasOfficial?'ALERTE OFFICIELLE':ice||mixed||snow||threshold?'VIGILANCE · PROCHAINES 72 H':'ÉTAT DES PRÉVISIONS';
  const watch=ice||mixed||snow||threshold;
  // Une seule boîte d'alerte : la carte détaillée. Sans alerte officielle, la ligne d'état reste (calme / à surveiller).
  $('status-line').className='status-line '+(hasOfficial?'alert':watch?'watch':'calm');$('status-line').hidden=hasOfficial;
  $('alert-box').innerHTML=hasOfficial?alertCards(state.official_alerts.items):'';
  // Avertissement : l'alerte passe au-dessus du plan de sortie; une veille ou un bulletin : juste en dessous.
  $('operations').classList.toggle('alert-top',hasOfficial&&state.official_alerts.items.some(a=>/avertissement|warning/i.test([a?.alert_name_fr,a?.alert_short_name_fr,a?.alert_type].filter(x=>typeof x==='string').join(' '))));
  $('status-line').innerHTML='<span class="tag '+(hasOfficial?'red':watch?'amber':'green')+'">'+(hasOfficial?'Alerte':watch?'À surveiller':'Calme')+'</span><span>'+esc(title)+'</span>';
  $('updated-at').textContent='Mis à jour à '+hhmm(state.updated_at);
  renderSeasonNotice();
  try{renderQuick()}catch(err){console.warn('aperçu',err)}
  $('status').className='signal '+(hasOfficial?'alert':ice||mixed||snow||threshold?'watch':'calm');$('status').innerHTML='<div><span class="tag '+(hasOfficial?'':ice||mixed||snow||threshold?'amber':'green')+'">'+label+'</span><h2>'+title+'</h2><p>Seuil opérationnel : '+S+' cm de nouvelle neige prévue. '+(threshold?'Les cm annoncés concernent la neige tombée; le seuil réel au sol reste à vérifier.':'Les quantités comparables ne permettent pas de confirmer l’atteinte des '+S+' cm au sol.')+'</p></div>';
  let ch=null;try{ch=chantiers()}catch(err){console.warn('chantiers',err)}
  try{const sm=summary72();if(ch&&!EQ)sm.text+=(ch.pave?'\nPaver : '+ch.pave:'')+'\nExcavation : '+ch.exc;
   $('status').insertAdjacentHTML('beforeend',sm.html);$('status-chantier').innerHTML=sm.html;
   document.querySelectorAll('.copy72').forEach(b=>b.onclick=async e=>{try{await navigator.clipboard.writeText(sm.text);e.target.textContent='Copié ✓'}catch{if(navigator.share)navigator.share({text:sm.text})}})}catch(err){console.warn('résumé 72 h',err)}
  try{erabliere()}catch(err){console.warn('érablière',err)}
  $('days').innerHTML=state.consensus.map((d,i)=>({d,i})).filter(({d,i})=>i<14||d.high_mean!=null||d.low_mean!=null||d.sources?.length||d.model_snow).map(({d,i})=>'<button class="day '+(selected===i?'active':'')+(d.tendance?' trend':'')+'" data-day="'+i+'" aria-pressed="'+(selected===i)+'"><span class="date">'+esc(dayLabel(d.date))+'</span><span class="symbol">'+symbol(d.risks)+'</span><strong>'+n(d.high_mean)+'° <span class="muted">/ '+n(d.low_mean)+'°</span></strong><small>'+(d.tendance?'Tendance · modèles':d.sources.length+' sources · '+esc(d.confidence))+'</small>'+(d.pop?'<small class="pop'+(d.pop.value>=60?' hi':'')+'" title="Probabilité de précipitations · '+esc(d.pop.sources.join(', '))+'">💧 '+d.pop.value+' %</small>':'')+'<small>Neige : '+(d.snow.mean_cm!=null?n(d.snow.mean_cm)+' cm':d.model_snow?'≈ '+n(d.model_snow.median_cm)+' cm <i class="muted" title="Somme heure par heure de la série des modèles, de 0 h à 24 h">(0–24 h)</i>':'non chiffrable')+'</small>'+(d.ensemble?'<small class="'+((d.ensemble.prob_2cm??d.ensemble.prob_5cm)>=30?'ens-high':'')+'">'+(d.ensemble.prob_2cm!=null?'2 cm+ : '+d.ensemble.prob_2cm:'5 cm+ : '+d.ensemble.prob_5cm)+' % (ensemble)</small>':'')+(d.nbm&&d.nbm.p_2_5cm>0?'<small class="'+(d.nbm.p_2_5cm>=30?'ens-high':'')+'" title="Plus forte probabilité sur une tranche de 6 h · NOAA NBM">2,5 cm+ en 6 h : '+d.nbm.p_2_5cm+' % (NBM)</small>':'')+(d.verglas_hrrr_h?'<small class="'+(d.verglas_hrrr_confirme?'ens-high':'')+'" title="Heures de pluie verglaçante prévues par le modèle HRRR">🧊 Verglas : '+d.verglas_hrrr_h+' h (HRRR'+(d.verglas_hrrr_confirme?'':', à confirmer')+')</small>':'')+(d.risques_a_confirmer?.length?'<small class="muted" title="Annoncé par une seule source pas encore assez fiable : affiché, sans alerte">À confirmer : '+esc(d.risques_a_confirmer.map(x=>x.risque).join(', '))+'</small>':'')+((d.risks||[]).some(r=>/Poudrerie|Glace \(vent\)/.test(r))?'<small class="ens-high">💨 '+((d.risks||[]).includes('Poudrerie')?'Poudrerie':'Glace (vent)')+' · '+n(d.rafales_kmh)+' km/h</small>':d.rafales_kmh>=40?'<small>💨 Rafales '+n(d.rafales_kmh)+' km/h</small>':'')+'</button>').join('');
  document.querySelectorAll('[data-day]').forEach(b=>b.addEventListener('click',()=>{selected=Number(b.dataset.day);render()}));
  renderPlan();try{renderNbm()}catch(err){console.warn('NBM',err)}try{renderRoutes()}catch(err){console.warn('routes',err)}try{renderTransport()}catch(err){console.warn('transport',err)}try{renderMoto()}catch(err){console.warn('motoneige',err)}renderDepth();renderComparison();renderOfficial();renderWinter();renderSources();renderReliability();
  $('previous').textContent=state.previous_at?'Depuis '+local(state.previous_at):'État de référence';$('changes').innerHTML=state.changes.map(c=>'<li>'+esc(c.text)+'</li>').join('');
}
function renderComparison(){
  const d=state.consensus[selected], q=d.snow;$('compare-title').textContent=dayLabel(d.date);$('compare-confidence').textContent='Confiance '+d.confidence.toLowerCase();
  $('mean-snow').textContent=q.mean_cm==null?'Indéterminée':n(q.mean_cm)+' cm';$('mean-note').textContent=q.count+' sources avec cm et périodes compatibles · '+dateOnly(d.date);
  let summary=q.mean_cm==null?'<b>Moyenne de neige indisponible</b><br><span class="muted">Moins de 2 sources avec une quantité en cm pour la même période. Les bulletins restent consultables ci-contre.</span>':'<b>Moyenne '+n(q.mean_cm)+' cm</b> · médiane '+n(q.median_cm)+' cm<br>Fourchette '+n(q.min_cm)+'–'+n(q.max_cm)+' cm · '+q.count+' sources';
  let html='<div class="summary-strip">'+summary+'</div>';
  if(d.high_range)html+='<p class="footnote">Maximum : moyenne '+n(d.high_mean)+' °C · sources de '+n(d.high_range[0])+' à '+n(d.high_range[1])+' °C. '+esc(d.confidence_reason)+'</p>';
  for(const source of state.sources.filter(working)){const row=d.sources.find(x=>x.source===source.id);html+='<div class="compare-row"><div class="source-name"><a href="'+esc(source.url)+'" target="_blank" rel="noopener">'+esc(source.name)+' ↗</a><small>'+(!row||stale(source)?'Hors consensus':'Consultée '+local(source.fetched_at,{month:undefined,day:undefined}))+'</small></div><div>'+esc(row?.risk||'Données indisponibles')+'<small>'+n(row?.high)+'° / '+n(row?.low)+'°</small></div><div class="qty">'+displayQty(row)+'<small>neige</small></div></div>'}
  $('compare').innerHTML=html;
}
// Alerte officielle ECCC : titre, validité, première phrase et texte complet (objets bruts : alert_name_fr, alert_text_fr,
// publication_datetime, expiration_datetime, event_end_datetime; sinon on parcourt headline / description / text, y compris {fr:…}).
function alertCards(items){
 return (items||[]).map(a=>{
  const strings=[];(function walk(o){if(!o||typeof o!=='object')return;for(const [k,v]of Object.entries(o)){if(['headline','description','event','text','textSummary'].includes(k)){if(typeof v==='string')strings.push(v);else if(v?.fr)strings.push(v.fr)}else if(typeof v==='object')walk(v)}})(a);
  const str=k=>typeof a?.[k]==='string'?a[k].trim():'';
  const title=str('alert_name_fr')||str('alert_short_name_fr')||strings[0]||'Alerte officielle',
   text=str('alert_text_fr')||strings.filter(x=>x!==title).join('\n\n'),
   lines=text.split(/\n+/).map(x=>x.trim()).filter(Boolean);
  let first=lines[0]||'';const m=first.match(/^(.+?[.!?])(\s|$)/);if(m)first=m[1];
  const quand=lines.find((x,i)=>i>0&&/^Quand\s*:/i.test(x));if(quand&&!/^Quand/i.test(first))first+=' · '+quand;
  const pub=a?.publication_datetime,end=a?.event_end_datetime||a?.expiration_datetime,where=str('feature_name_fr');
  const when=[pub?'Émis '+local(pub):'',end?'valide jusqu’au '+local(end):'',where].filter(Boolean).join(' · ');
  const more=text&&lines.length>1||text.length>first.length+2;
  return '<div class="alert-box"><h3>'+esc(title)+'</h3>'+(when?'<span class="al-when">'+esc(when)+'</span>':'')+(first?'<p class="al-first">'+esc(first)+'</p>':'')+(more?'<details><summary>Lire l’alerte complète</summary><p class="al-full">'+esc(text)+'</p></details>':'')+'</div>'}).join('');
}
function renderOfficial(){
 const s=state.sources.find(s=>s.id==='eccc');
 let html='';
 if(state.official_alerts?.status!=='ok')html+='<p class="official-alert">État des alertes officielles non vérifié.</p>';
 else if(!state.official_alerts.items.length)html+='<p class="muted">Aucune alerte officielle retournée pour les coordonnées lors de la collecte.</p>';
 else html+=alertCards(state.official_alerts.items);
 html+='<p class="footnote">Émis : '+local(s?.issued_at)+' · '+esc(s?.region||'secteur de Saint-Georges')+'</p>';
 const periods=(s?.periods||[]).filter(p=>p.date>=state.consensus[0].date).slice(0,7);
 html+=periods.map((p,i)=>'<details '+(i<3?'open':'')+'><summary>'+esc(p.label)+' · '+esc(p.risk)+'</summary><p>'+esc(p.text)+'</p></details>').join('');
 if(!periods.length)html+='<p>Bulletin indisponible. Consulte la source officielle.</p>';
 html+='<p class="footnote">Verglas en mm et franchissement des 5 cm : non déterminables si le fournisseur ne les chiffre pas. Fonte et tassement non modélisés ici.</p>';
 $('official').innerHTML=html;
 $('hourly').innerHTML=(s?.hourly||[]).filter(h=>Date.parse(h.time)>=Date.now()-3600000).map(h=>'<tr><td>'+hhmm(h.time)+'</td><td class="cond"><span class="ico">'+symbol([riskOf(h.condition)])+'</span>'+esc(h.condition)+'</td><td>'+(h.pop!=null?'<span class="pop'+(h.pop>=60?' hi':'')+'">'+h.pop+' %</span>':'<span class="muted">—</span>')+'</td><td>'+n(h.temp)+' °C</td><td>'+n(h.wind)+' / '+n(h.gust)+' km/h</td></tr>').join('')||'<tr><td colspan="5">Aucune prévision horaire actuelle disponible.</td></tr>';
}
function renderSources(){
 $('source-cards').innerHTML=state.sources.filter(working).map(s=>'<article class="panel"><div class="section-heading"><h2>'+esc(s.name)+'</h2><span class="tag '+(stale(s)?'amber':'green')+'">'+(stale(s)?s.status==='stale'?'Anciennes données':'Non disponible':'Données actuelles')+'</span></div><span class="meta">Consultée : '+local(s.fetched_at)+'</span><span class="meta">Émise : '+local(s.issued_at)+'</span><p>'+esc(s.error||s.note||'')+'</p><a href="'+esc(s.url)+'" target="_blank" rel="noopener">Voir la prévision originale ↗</a></article>').join('');
}
function med(a){if(!a.length)return null;const b=a.slice().sort((x,y)=>x-y),m=b.length>>1;return b.length%2?b[m]:(b[m-1]+b[m])/2}
// Série horaire canonique (data/weather.json -> hourly_precip, publiée par collect.py) : la SEULE source de neige
// et de pluie chiffrées de l'app. Neige : médiane pondérée des modèles par heure (poids de confiance), la même que le
// plan de sortie; pluie : même méthode avec les poids « pluie ». Chaque ligne couvre [t, t + 1 h[. Tous les totaux
// (plan, résumé 72 h, blocs jour/nuit, chantiers, heure par heure) sont des sommes de cette série, avec leur fenêtre écrite.
// Anciennes données sans hourly_precip : neige seulement (hourly_snow), pluie « — » jusqu'au prochain passage du robot.
const TZQ='America/Toronto',HR=3600e3;
let _ser=null;
function series(){const src=state.hourly_precip||state.hourly_snow||[];if(_ser&&_ser.src===src)return _ser.rows;
 const f=v=>Number.isFinite(v)?v:null,rows=src.map(h=>({t:Date.parse(h.time),sn:f(h.snow_cm),lo:f(h.snow_lo??h.lo),hi:f(h.snow_hi??h.hi),n:h.n||0,rn:f(h.rain_mm),rlo:f(h.rain_lo),rhi:f(h.rain_hi),rh:f(h.rain_h_mm)})).filter(r=>Number.isFinite(r.t)).sort((a,b)=>a.t-b.t);
 _ser={src,rows};return rows}
// Somme de la série sur [a, b[ (ms) : neige (sn, fourchette slo-shi) et pluie (rn, rlo-rhi), heures couvertes, fin réellement couverte.
function sumWin(a,b){const o={sn:0,slo:0,shi:0,rn:0,rlo:0,rhi:0,hs:0,hr:0,end:null,nmax:0};
 for(const r of series()){if(r.t<a||r.t>=b)continue;
  if(r.sn!=null){o.sn+=r.sn;o.slo+=r.lo??r.sn;o.shi+=r.hi??r.sn;o.hs++;o.end=r.t+HR;o.nmax=Math.max(o.nmax,r.n)}
  if(r.rn!=null){o.rn+=r.rn;o.rlo+=r.rlo??r.rn;o.rhi+=r.rhi??r.rn;o.hr++}}
 return o}
const r1=v=>Math.round(v*10)/10;
const wkH=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat('fr-CA',{timeZone:TZQ,weekday:'short',hour:'numeric',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));return p.weekday+' '+(+p.hour)+' h'+(+p.minute?' '+p.minute:'')};
const winLbl=(a,b)=>wkH(a)+' → '+wkH(b);
// Épisode du plan : heures de la série additionnées pour total_cm (total_fenetre, écrit par plan.py).
const planWin=p=>(p.total_fenetre||[p.debut,p.fin]).map(Date.parse);
const planLbl=p=>winLbl(...planWin(p));
const planCm=p=>{if(!p.total_fenetre)return p.total_cm;const o=sumWin(...planWin(p));return o.hs?r1(o.sn):p.total_cm};
function summary72(){
 // Résumé des 72 prochaines heures : heures entières, de l'heure en cours à +72 h, lues dans la série canonique.
 const now=Math.floor(Date.now()/HR)*HR,end=now+72*HR,S=series(),win=sumWin(now,end),rows=S.filter(r=>r.t>=now&&r.t<end);
 const wl=winLbl(now,Math.min(end,win.end||end));
 const fmtDay=t=>new Intl.DateTimeFormat('fr-CA',{weekday:'short',day:'numeric',timeZone:TZQ}).format(t),key=t=>new Intl.DateTimeFormat('en-CA',{timeZone:TZQ}).format(t);
 // Pluie par jour local (0 h-24 h), comme l'onglet Chantiers.
 const dayRain={};for(const r of S)if(r.rn!=null){const k=key(r.t);dayRain[k]=(dayRain[k]||0)+r.rn}
 // Heure humide : pluie de 0,2 mm ou plus, ou neige de 0,2 cm ou plus.
 const hrs=rows.filter(r=>r.rn!=null||r.sn!=null),wet=hrs.filter(r=>(r.rn||0)>=0.2||(r.sn||0)>=0.2),first=wet[0]?wet[0].t:null;
 // Jours touchés par la fenêtre : un jour partiel (ex. lundi 0 h-7 h) compte s'il y tombe de la pluie.
 const days=(state.consensus||[]).filter(d=>{const a=Date.parse(d.date+'T00:00:00-05:00'),b=a+86400e3,cover=(Math.min(b,end)-Math.max(a,now))/HR;return cover>=1&&(cover>=6||(dayRain[d.date]||0)>=0.2)}).slice(0,4);
 const pops=days.map(d=>d.pop?.value).filter(v=>v!=null),pop=pops.length?Math.max(...pops):null;
 const hi=days.map(d=>d.high_mean).filter(v=>v!=null),lo=days.map(d=>d.low_mean).filter(v=>v!=null),gust=days.map(d=>d.rafales_kmh).filter(v=>v!=null);
 const range=a=>a.length?(Math.round(Math.min(...a))===Math.round(Math.max(...a))?n(Math.round(a[0])):n(Math.round(Math.min(...a)))+' à '+n(Math.round(Math.max(...a))))+' °C':'—';
 const hasR=win.hr>0,rr=hasR?' ('+n(r1(win.rlo))+'–'+n(r1(win.rhi))+')':'',dry=hrs.length-wet.length;
 const snTxt='≈ '+n(r1(win.sn))+' cm ('+n(r1(win.slo))+'–'+n(r1(win.shi))+')',rnTxt=(hasR?n(r1(win.rn))+' mm'+rr:'—')+(pop!=null?' @ '+pop+' %':'');
 // [libellé, valeur, fenêtre des heures additionnées]
 const lines=[['💧 Pluie 72 h',rnTxt,wl],
  ...(win.sn>=0.5?[['❄ Neige 72 h',snTxt,wl]]:[]),
  ['☀ Jour',range(hi)],['☾ Nuit',range(lo)],
  ...days.filter(d=>d.forte_pluie&&Date.parse(d.forte_pluie.heure)<end).slice(0,1).map(d=>['⛈ Averse',(d.forte_pluie.orage?'orage':'forte pluie')+' '+fmtDay(Date.parse(d.forte_pluie.heure))+' vers '+hhmm(d.forte_pluie.heure)]),
  ['💨 Vent',gust.length?'rafales jusqu’à '+Math.round(Math.max(...gust))+' km/h':'—'],
  ['⏱ Sec',hrs.length?'≈ '+dry+' h sans précipitation sur '+hrs.length+(first?' · première précipitation '+fmtDay(first)+' vers '+hhmm(new Date(first).toISOString()):''):'—']];
 const rowsH=days.map(d=>{const k=d.date,mm=dayRain[k];return '<li><span>'+esc(dayLabel(d.date))+'</span><span class="ico">'+symbol(d.risks)+'</span><b>'+n(Math.round(d.high_mean))+'° / '+n(Math.round(d.low_mean))+'°</b><span>'+(mm!=null?n(r1(mm))+' mm':'—')+(d.pop?' @ '+d.pop.value+' %':'')+'</span></li>'}).join('');
 const text='Prochaines 72 h (Saint-Prosper)\n'+lines.map(([a,b,w])=>a.replace(/^\S+ /,'')+(w?' ('+w+')':'')+' : '+b).join('\n')+'\n'+days.map(d=>dayLabel(d.date)+' : '+n(d.high_mean)+'° / '+n(d.low_mean)+'°'+(d.pop?', '+d.pop.value+' %':'')).join('\n');
 return {html:'<div class="sum72"><div class="sum72-head"><b>Prochaines 72 h</b><button type="button" class="ghost copy72">Copier</button></div><dl>'+lines.map(([a,b,w])=>'<div><dt>'+a+'</dt><dd>'+b+(w?'<small class="q-range">'+esc(w)+'</small>':'')+'</dd></div>').join('')+'</dl><ul>'+rowsH+'</ul><small class="muted">Neige et pluie : médiane de '+win.nmax+' modèles pondérée par leur fiabilité, heure par heure, additionnée de '+esc(wl)+' (fourchette entre parenthèses; même série que le plan et l’aperçu). Pluie par jour : 0 h–24 h. Probabilité : la plus haute des sources.</small></div>',text};
}
function chantiers(){
 // Planification des chantiers (excavation et pavage) : pluie prévue jour par jour (médiane des modèles),
 // heures sèches de jour, et état du sol d'après la pluie des jours précédents (indice qui s'assèche de 15 % par jour).
 const P=$('chantier-panel');if(!P)return;
 const tz='America/Toronto',key=t=>new Intl.DateTimeFormat('en-CA',{timeZone:tz}).format(t),hourOf=t=>+new Intl.DateTimeFormat('en-CA',{timeZone:tz,hour:'numeric',hourCycle:'h23'}).format(t);
 // Pluie du jour = somme, de 0 h à 24 h (jour local), de la série canonique (médiane des modèles pondérée par leur fiabilité
 // mesurée pour la pluie, heure par heure) : mêmes chiffres que le résumé 72 h.
 // Heures sèches : médiane des seuls modèles à pas horaire (rain_h_mm) : NBM et MétéoMédia, par tranches de 6 h, transformeraient une averse en 6 h de pluie.
 const today=key(Date.now()),dayRain={},dayN={},dry={},seen={};
 for(const r of series()){const k=key(r.t);if(k<today)continue;
  if(r.rn!=null){dayRain[k]=(dayRain[k]||0)+r.rn;dayN[k]=(dayN[k]||0)+1}
  if(r.rh!=null){const hr=hourOf(r.t);if(hr>=7&&hr<18&&r.t>=Date.now()-HR){seen[k]=(seen[k]||0)+1;if(r.rh<0.1)dry[k]=(dry[k]||0)+1}}}
 const dayMm=k=>dayN[k]>=18||(k===today&&dayN[k]>=3)?dayRain[k]:null;
 // Pluie observée : relevé Climat Québec de Saint-Prosper si publié, sinon pluviomètre automatique le plus proche.
 const obs={};for(const [d,v] of Object.entries(state.pluie_obs||{}))if(v.h>=18)obs[d]=v.mm;
 for(const r of state.climate?.records||[])if(r.rain_mm!=null)obs[r.date]=r.rain_mm+(r.snow_cm&&r.tmax!=null&&r.tmax>2?r.snow_cm:0);
 let S=0;const start=new Date(Date.now()-14*86400e3);for(let i=0;i<14;i++){const k=key(start.getTime()+i*86400e3);S=S*0.85+(obs[k]||0)}
 const days=(state.consensus||[]).slice(0,10),soilLbl=s=>s<10?['Sec','green']:s<25?['Humide','amber']:['Détrempé','red'];
 const badge=([t,c])=>'<span class="tag '+c+'">'+t+'</span>';
const G=state.gel_sol&&state.gel_sol.gel_m!=null?state.gel_sol:null,proj=Object.fromEntries((G?.projection||[]).map(p=>[p.date,p.gel_m]));
 const gelDay=k=>G?(k<=G.date?G.gel_m:proj[k]??null):null,cm=m=>Math.round(m*100)+' cm';
 const rows=[],goodPave=[],goodExc=[],goodSap=[];
 // Usine d'asphalte ouverte de la mi-mai à la mi-novembre : pas de pavage le reste de l'année.
 const paveOn=k=>{const md=+k.slice(5).replace('-','');return md>=515&&md<=1115},anyPave=!EQ&&days.some(d=>paveOn(d.date));
 $('th-pave').hidden=!anyPave;
 // Saison des sucres (15 févr. au 30 avril) : coulée quand il gèle la nuit (idéal -2 °C et moins) et dégèle le jour (idéal 3 à 10 °C).
 const sugar=false;
 // Gel du sol : indice de gel cumulé (degrés-jours sous 0 °C, qui se perd au dégel).
 let FI=0;for(const r of (state.climate?.records||[]).slice(-21))if(r.tmax!=null&&r.tmin!=null)FI=Math.max(0,FI*0.9-(r.tmax+r.tmin)/2);
 let prevLow=null;
 for(const d of days){const mm=dayMm(d.date),pop=d.pop?.value??null,hi=d.high_mean,soil=S;
  if(hi!=null&&d.low_mean!=null)FI=Math.max(0,FI*0.9-(hi+d.low_mean)/2);
  const gp=gelDay(d.date),rain=mm??0,dh=seen[d.date]?dry[d.date]||0:null,frozen=gp!=null?gp>=0.3:FI>=15;
  let exc=rain>=10||soil>=40||(rain>=5&&(pop??0)>=70)?['À éviter','red']:rain<3&&(pop??0)<50&&soil<20?['Bon','green']:['Moyen','amber'];
  if(frozen)exc=['Sol gelé','amber'];
  const night=[prevLow,d.low_mean].filter(v=>v!=null),lo=night.length?Math.min(...night):null;prevLow=d.low_mean;
  const sap=hi==null||lo==null?['—','']:lo<=-2&&hi>=3&&hi<=10?['Bonne','green']:lo<=0&&hi>0&&hi<=14?['Possible','amber']:hi<=0?['Gel (rien)','']:['Nuit douce','red'];
  if(sap[1]==='green')goodSap.push(d);
  let pave=!paveOn(d.date)?['Usine fermée','']:rain>=2||(pop??0)>=60||hi==null||hi<5||soil>=40?['À éviter','red']:rain<0.5&&(pop??0)<40&&hi>=10&&soil<25&&(dh==null||dh>=8)?['Bon','green']:['Moyen','amber'];
  if(exc[0]==='Bon')goodExc.push(d);if(pave[0]==='Bon')goodPave.push(d);
  rows.push('<tr'+(d.tendance?' class="trend"':'')+'><td>'+esc(dayLabel(d.date).replace(/ \S+\.?$/,''))+'</td><td class="ico">'+symbol(d.risks)+'</td>'+(EQ?'':'<td>'+badge(exc)+'</td>')+(anyPave?'<td>'+badge(pave)+'</td>':'')+(sugar?'<td>'+badge(sap)+'</td>':'')+'<td>'+n(hi==null?null:Math.round(hi))+'° / '+n(d.low_mean==null?null:Math.round(d.low_mean))+'°'+(hi>=30?'<br><small class="hot">🥵 Chaleur : apporter de l’eau</small>':'')+'</td><td>'+(mm!=null?n(Math.round(mm*10)/10)+' mm':'—')+(pop!=null?' @ '+pop+' %':'')+(d.forte_pluie?'<br><small class="storm">'+(d.forte_pluie.orage?'⛈ Orage':'🌧 Forte pluie')+' vers '+hhmm(d.forte_pluie.heure)+'</small>':'')+(d.foudre_hrrr&&!d.forte_pluie?.orage?'<br><small class="storm" title="Menace d’éclairs prévue par le modèle HRRR, non confirmée par Environnement Canada">⚡ Foudre possible vers '+hhmm(d.foudre_hrrr)+'</small>':'')+'</td><td>'+(dh!=null?dh+' / '+seen[d.date]+' h':'—')+'</td><td>'+badge(soilLbl(soil))+(gp>=0.05?'<br><small>Gel ≈ '+cm(gp)+'</small>':'')+'</td></tr>');
  S=S*0.85+rain}
 S=0;for(let i=0;i<14;i++){const k=key(start.getTime()+i*86400e3);S=S*0.85+(obs[k]||0)}
 $('chantier-rows').innerHTML=rows.join('');
 const sl=soilLbl(S);$('chantier-sol').className='tag '+sl[1];$('chantier-sol').textContent='Sol aujourd’hui : '+sl[0];
 const list=a=>a.length?a.map(d=>dayLabel(d.date).replace(/ \S+\.?$/,'')).join(', '):'aucun';
 $('chantier-best').innerHTML=(anyPave?'<b>Bons jours pour paver :</b> '+esc(list(goodPave)):'<b>Pavage :</b> usine d’asphalte fermée (ouverte de la mi-mai à la mi-novembre)')+'<br><b>Bons jours pour l’excavation :</b> '+esc(list(goodExc))+(sugar?'<br><b>Bonnes coulées (érablière) :</b> '+esc(list(goodSap)):'')+(G?'<span class="gel-card"><b>Gel dans le sol</b> (MTQ '+esc(G.station)+', '+esc(dateOnly(G.date))+') : <strong>'+(G.gel_m>0?cm(G.gel_m):'aucun')+'</strong>'+(G.degel_m>0?' · dégelé sur '+cm(G.degel_m)+' en surface':'')+(G.normale_m!=null?' · normale à cette date '+cm(G.normale_m):'')+((G.projection||[]).length?' · dans '+G.projection.length+' jours ≈ '+cm(G.projection[G.projection.length-1].gel_m):'')+(G.hiver_passe_max_m!=null?' · hiver passé : '+n(G.hiver_passe_max_m)+' m au plus creux':'')+(G.max_moyen_m!=null?' (moyenne '+n(G.max_moyen_m)+' m)':'')+(G.status==='stale'?' · données non mises à jour':'')+'</span>':'');
if(EQ){const g=$('chantier-best').querySelector('.gel-card');$('chantier-best').innerHTML=g?g.outerHTML:''}
 $('chantier-note').textContent='Pluie : cumul de 0 h à 24 h de chaque jour, médiane des modèles pondérée par leur fiabilité mesurée pour la pluie, heure par heure (même série que le résumé 72 h et l’aperçu) @ probabilité la plus haute des sources. Heures sèches : heures de 7 h à 18 h sans pluie selon la médiane pondérée des modèles heure par heure (NBM et MétéoMédia, donnés par tranches de 6 h, n’y comptent pas). Foudre : menace d’éclairs prévue par le modèle HRRR (à confirmer par Environnement Canada). Sol : pluie des 14 derniers jours (Climat Québec ou pluviomètre le plus proche) qui sèche d’environ 15 % par jour, plus la pluie prévue. Pavage « Bon » : moins de 0,5 mm, moins de 40 %, 10 °C et plus, 8 h sèches et sol pas détrempé. Excavation « Bon » : moins de 3 mm, moins de 50 % et sol sec. Gel dans le sol : sonde du MTQ sous la chaussée déneigée de Saint-Georges (≈ 2 jours de décalage), prolongée avec les températures prévues; sous un terrain enneigé, le gel est moins creux. « Sol gelé » à 30 cm et plus. Forte pluie : début de 1,5 mm/h ou 4 mm en 3 h (médiane des modèles) ou orage annoncé par Environnement Canada. Érable (15 févr. au 30 avril) : « Bonne » coulée = nuit à -2 °C ou moins puis jour entre 3 et 10 °C; « Possible » = gel la nuit et dégel le jour hors de ces valeurs; « Nuit douce » = pas de gel, la coulée s’arrête. Les jours éloignés (en pâle) sont une tendance.';
 return {pave:anyPave?list(goodPave):null,exc:list(goodExc),sap:sugar?list(goodSap):null};
}
function sapDays(){
 // Coulée d'érable : nuit à -2 °C ou moins (la nuit d'avant, ou celle du jour) puis journée entre 3 et 10 °C.
 // Heure par heure (d.seve, modèles horaires) : une « bonne » journée sans au moins 4 h de dégel n'est que « possible ».
 const out=[];let prev=null;
 for(const d of (state.consensus||[])){const hi=d.high_mean,night=[prev,d.low_mean].filter(v=>v!=null),lo=night.length?Math.min(...night):null;prev=d.low_mean;
  let v=hi==null||lo==null?['—','']:lo<=-2&&hi>=3&&hi<=10?['Bonne','green']:lo<=0&&hi>0&&hi<=14?['Possible','amber']:hi<=0?['Gel (rien)','']:['Nuit douce','red'];
  const s=d.seve;if(s&&v[1]==='green'&&s.heures_degel<4)v=['Possible','amber'];
  out.push({d,lo,hi,v,s})}
 return out;
}
function mmdd(date){return (date.getMonth()+1)*100+date.getDate()}
function erabliere(){
 const E=state.erable;if(!E)return;
 const now=new Date(),md=mmdd(now),[a,b]=[E.onglet_visible.debut,E.onglet_visible.fin].map(x=>+x.replace('-','')),days=sapDays();
 // Un redoux de décembre ou de janvier n'est pas le début de la saison : on ne regarde les coulées prévues qu'à partir du 1er février.
 const first=days.findIndex((x,i)=>+x.d.date.slice(5).replace('-','')>=201&&+x.d.date.slice(5).replace('-','')<=430&&x.v[1]==='green'&&days.slice(i,i+7).filter(y=>y.v[1]==='green').length>=2);
 const visible=md>=a&&md<=b;
 $('tab-erabliere').hidden=!visible;if(!visible)return;
 const yr=now.getMonth()>=8?now.getFullYear()+1:now.getFullYear(),at=s=>new Date(yr+'-'+s+'T12:00:00-05:00');
 const pc=E.premiere_coulee||{},est=at(pc.estimation||pc.estimation_2027||pc.normale_1964_2024||'03-10'),lead=E.avance_entaillage_jours*86400e3,fmt=t=>new Intl.DateTimeFormat('fr-CA',{weekday:'long',day:'numeric',month:'long',timeZone:'America/Toronto'}).format(t);
 let start=est,how='estimation de saison (de '+fmt(at(E.premiere_coulee.plus_tot)).replace(/^\S+ /,'')+' au '+fmt(at(E.premiere_coulee.plus_tard)).replace(/^\S+ /,'')+')';
 if(first>=0){start=new Date(days[first].d.date+'T12:00:00-05:00');how='prévisions météo'}
 const tap=new Date(start-lead),left=Math.round((tap-now)/86400e3),startPast=start<now;
 const good=days.filter(x=>x.v[1]==='green').length,poss=days.filter(x=>x.v[1]==='amber').length;
 const title=startPast&&first>=0?'Ça coule : '+good+' bonne(s) journée(s) de coulée prévue(s).':left<=0?'Il est temps d’entailler.':'Entailler vers le '+fmt(tap)+'.';
 $('sap-status').className='signal '+(left<=0||first>=0?'watch':'calm');
 $('sap-status').innerHTML='<div><span class="tag '+(left<=0||first>=0?'amber':'green')+'">ENTAILLAGE · 1000 ENTAILLES</span><h2>'+esc(title)+'</h2><p>Première coulée attendue : <b>'+esc(fmt(start))+'</b> ('+esc(how)+'). On entaille environ '+E.avance_entaillage_jours+' jours avant'+(left>0?' : dans '+left+' jour'+(left>1?'s':'')+'.':'.')+'</p><ul class="sap-why">'+E.raisons.map(r=>'<li>'+esc(r)+'</li>').join('')+'</ul></div>';
 $('sap-count').textContent=good+' bonnes · '+poss+' possibles';$('sap-count').className='tag '+(good?'green':'');
 $('sap-rows').innerHTML=days.map(x=>'<tr'+(x.d.tendance?' class="trend"':'')+'><td>'+esc(dayLabel(x.d.date).replace(/ \S+\.?$/,''))+'</td><td class="ico">'+symbol(x.d.risks)+'</td><td><span class="tag '+x.v[1]+'">'+x.v[0]+'</span></td><td>'+n(x.lo==null?null:Math.round(x.lo))+'°</td><td>'+n(x.hi==null?null:Math.round(x.hi))+'°</td><td>'+(x.s?x.s.heures_degel+' h'+(x.s.ecart_modeles_c!=null?' <small class="'+(x.s.ecart_modeles_c>4?'hot':'muted')+'" title="Écart moyen entre les modèles l’après-midi">'+(x.s.ecart_modeles_c>4?'incertain':'± '+n(x.s.ecart_modeles_c)+'°')+'</small>':''):'—')+'</td><td>'+(x.d.pop?x.d.pop.value+' %':'—')+'</td></tr>').join('');
 $('sap-note').textContent=E.regle+' Dégel : heures au-dessus de 0 °C entre 8 h et 20 h selon la médiane des modèles heure par heure; une « bonne » journée avec moins de 4 h de dégel devient « possible ». « Incertain » : les modèles diffèrent de plus de 4 °C l’après-midi. Les max et min viennent des sites, pondérés par leur fiabilité mesurée. Normale : environ '+E.jours_coulee_normale_mars_avril+' bonnes journées en mars et avril. Les jours éloignés (en pâle) sont une tendance.';
}
function homeTab(){const md=mmdd(new Date());return md>=1101||md<=415?'operations':'chantier'}
function observedSeason(records,verglasConfirmes=[]){
 // Mêmes règles que l'analyse historique : épisodes de 5 cm+ (pause d'un jour max) et sorties (5 cm accumulés).
 const rows=records.filter(r=>r.snow_cm!=null).slice().sort((a,b)=>a.date.localeCompare(b.date));
 const eps=[];let cur=null,last=null;
 for(const r of rows){if(r.snow_cm<0.2)continue;const t=Date.parse(r.date);if(cur&&t-last>2*86400000){eps.push(cur);cur=null}cur=cur||{start:r.date,total:0};cur.total+=r.snow_cm;last=t}
 if(cur)eps.push(cur);
 // Mêmes règles que scripts/normales.py. Jours de déneigement : 2 cm accumulés à la station (≈ 5 cm dans les stationnements,
 // environ 30 jours par hiver comme le constate l'équipe). Heures-machine : règle du plan, calibrée à 225 h pour un hiver normal.
 const H=state.normale_date?.heures||{facteur:1,ratio_stationnement:2.5,heures_slush:4},dur=cm=>cm<=10?4:4+1.5*Math.ceil((cm-10)/10);
 let acc=0,jours=0,fonte=0,heures=0;const byMonth={};
 for(const r of rows){const s=r.snow_cm,rain=r.rain_mm||0;
  if(rain>=5){acc=0;continue} // la pluie fait fondre
  if(s>=0.2){acc+=s}else if((r.tmax!=null&&r.tmax>=4)||rain>=2)acc=0; // les petites chutes s'additionnent jusqu'à un redoux
  if(acc>=2){jours++;heures+=dur(acc*H.ratio_stationnement);acc=0}}
 // Fontes sur la neige au sol (slush à nettoyer) : début d'un redoux (4 °C et plus ou 5 mm de pluie) avec 5 cm et plus au sol.
 {let ground=0,warmPrev=false;for(const r of records.slice().sort((a,b)=>a.date.localeCompare(b.date))){const tx=r.tmax,rain=r.rain_mm||0,d=r.depth_cm;
  ground=d!=null?d:ground+(r.snow_cm||0);const warm=(tx!=null&&tx>=4)||rain>=5;
  if(warm&&ground>=5&&!warmPrev){fonte++;heures+=H.heures_slush}warmPrev=warm;
  if(d==null&&tx!=null&&tx>0)ground=Math.max(0,ground-tx*0.5-rain*0.5)}}
 heures=Math.round(heures*H.facteur);
 // Vent : poudrerie (froid) ou glace (près de 0 °C) les jours sans tempête, avec 5 cm et plus au sol.
 let poudrerie=0,glaceVent=0;const vent=state.vent_saison||{},byDate=Object.fromEntries(rows.map(r=>[r.date,r]));
 for(const [day,g] of Object.entries(vent)){const r=byDate[day];if(!r||g<50||(r.depth_cm??0)<5||(r.snow_cm??0)>=5||r.tmax==null)continue;
  if(r.tmax<=0)poudrerie++;else if(r.tmax<=3)glaceVent++}
 for(const e of eps.filter(e=>e.total>=5)){const m=e.start.slice(5,7);byMonth[m]=(byMonth[m]||0)+1}
 let pluie=0;const vd=new Set(verglasConfirmes); // verglas : pluie + gel à la station, ou confirmé par l'équipe
 for(const r of records){const rain=r.rain_mm;if(rain==null||r.tmax==null||r.tmin==null)continue;
  if(rain>=1&&r.tmin<=-1&&r.tmax<=2)vd.add(r.date);else if(rain>=2&&['12','01','02','03'].includes(r.date.slice(5,7)))pluie++}
 const verglas=vd.size;
 return {heures,poudrerie,glaceVent,t5:eps.filter(e=>e.total>=5).length,t15:eps.filter(e=>e.total>=15).length,t25:eps.filter(e=>e.total>=25).length,jours,fonte,verglas,pluie,byMonth};
}
// Version équipe ou clients : les statistiques d'opérations (heures, sorties, jours de déneigement, poudrerie, fontes, glace) restent privées.
const OPS=/Heures de déneigement|Sorties de déneigement|Jours de déneigement|poudrerie|Fontes à nettoyer|Glace au sol/i;
function seasonBar(label,done,exp,norm,unit=''){
 if(!exp||(EQ&&OPS.test(label)))return '';
 const max=Math.max(exp.max,norm,done,1),pct=v=>Math.min(100,v/max*100);
 return '<div class="season-row"><div class="season-label"><b>'+label+'</b><span>'+n(done)+unit+' à ce jour · '+n(exp.central)+unit+' attendus ('+n(exp.min)+'–'+n(exp.max)+')</span></div><div class="season-bar"><span class="range" style="left:'+pct(exp.min)+'%;width:'+(pct(exp.max)-pct(exp.min))+'%"></span><span class="done" style="width:'+pct(done)+'%"></span><i class="normal" style="left:'+pct(norm)+'%" title="Normale : '+n(norm)+unit+'"></i></div></div>';
}
function renderSeason(){
 const e=state.saison_estimation;if(!e){$('season-panel').hidden=true;return}$('season-panel').hidden=false;
 const vc=Object.values(opsMerged()).filter(v=>v.type==='verglas'&&v.etat==='confirme'&&v.date>=(state.climate.start||'')).map(v=>v.date);
 const o=observedSeason(state.climate.records,vc),a=e.attendu_total,no=e.normale;
 // À pareille date : cet hiver, hiver dernier (mêmes règles) et normale des 15 hivers récents.
 const cut=state.climate.last_date;
 if(cut){const md=cut.slice(5),prevCut=(+cut.slice(0,4)-1)+cut.slice(4),P=state.precedent?.records?.filter(r=>r.date<=prevCut),N=state.normale_date?.par_date?.[md];
  const sum=rs=>rs.reduce((t,r)=>t+(r.snow_cm||0),0),cur=state.climate.records.filter(r=>r.date<=cut),p=P?.length?observedSeason(P):null;
  const lines=[['Neige tombée',sum(cur),P?.length?sum(P):null,N?.neige_cm,' cm'],['Tempêtes de 5 cm et plus',o.t5,p?.t5,N?.tempetes_5cm,''],['Grosses tempêtes (15 cm et plus)',o.t15,p?.t15,N?.tempetes_15cm,''],['Jours de déneigement',o.jours,p?.jours,N?.jours_deneigement,''],['Fontes à nettoyer (slush, pluie sur la neige)',o.fonte,p?.fonte,N?.sorties_fonte,''],['Jours de verglas (probables + confirmés)',o.verglas,p?.verglas,N?.jours_verglas,''],['Jours de pluie en hiver (déc. à mars)',o.pluie,p?.pluie,N?.jours_pluie,'']];
  const f=(v,u)=>v==null?'—':n(Math.round(v*10)/10)+u,cls=(v,nv)=>v==null||nv==null?'':v>nv*1.15+0.4?'up':v<nv*0.85-0.4?'down':'';
  const shown=lines.filter(l=>!(EQ&&OPS.test(l[0])));
  $('season-compare').innerHTML='<div class="section-heading"><h3>À pareille date · '+esc(new Intl.DateTimeFormat('fr-CA',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(cut+'T12:00:00Z')))+'</h3></div><div class="table-scroll"><table class="cmp"><thead><tr><th></th><th>Cet hiver</th><th>Hiver dernier</th><th>Normale</th></tr></thead><tbody>'+shown.map(([l,a,b,c,u])=>'<tr><td>'+l+'</td><td class="'+cls(a,c)+'"><b>'+f(a,u)+'</b></td><td>'+f(b,u)+'</td><td class="muted">'+f(c,u)+'</td></tr>').join('')+'</tbody></table></div><p class="footnote">Cumuls du 1er octobre au '+esc(dateOnly(cut))+' (dernier relevé publié), mêmes règles pour les trois colonnes. Hiver dernier : '+esc(state.precedent?.season||'—')+(P?.length&&P[0].date>prevCut.slice(0,4)+'-10-15'?' (octobre manquant)':'')+'. Normale : moyenne des '+esc(state.normale_date?.periode||'15 hivers récents')+'. En vert : sous la normale; en orange : au-dessus.</p>';
 }
 $('season-updated').textContent='Estimation du '+dateOnly(e.mis_a_jour);
 $('season-progress').innerHTML='<p class="muted">Ce qui est tombé depuis le 1er octobre (relevés publiés) comparé à ce qu’on attend pour tout l’hiver '+esc(e.saison)+'. Le trait blanc marque la normale.</p>'+seasonBar('Tempêtes de 5 cm et plus',o.t5,a.tempetes_5cm,no.tempetes_5cm)+seasonBar('Grosses tempêtes (15 cm et plus)',o.t15,a.tempetes_15cm,no.tempetes_15cm)+seasonBar('Sorties de déneigement au total (neige + poudrerie)',o.jours+o.poudrerie,a.sorties_total,no.sorties_total)+seasonBar('Jours de déneigement (neige)',o.jours,a.jours_deneigement,no.jours_deneigement)+seasonBar('Sorties de poudrerie (vent, sans tempête)',o.poudrerie,a.sorties_poudrerie,no.sorties_poudrerie)+seasonBar('Fontes à nettoyer (slush, pluie sur la neige)',o.fonte,a.sorties_fonte,no.sorties_fonte)+seasonBar('Glace au sol par grand vent (abrasif)',o.glaceVent,a.jours_glace_vent,no.jours_glace_vent)+seasonBar('Jours de verglas (pluie qui gèle, probables + confirmés)',o.verglas,a.jours_verglas,no.jours_verglas)+seasonBar('Jours de pluie en hiver (déc. à mars)',o.pluie,a.jours_pluie,no.jours_pluie)+seasonBar('Neige totale',state.climate.total_cm||0,a.neige_cm,no.neige_cm,' cm');
 const nx=state.consensus||[],cnt=k=>nx.filter(d=>(d.risks||[]).includes(k)).length;
 $('season-progress').innerHTML+='<div class="season-next"><b>Dans les 14 prochains jours</b><span>❄ '+cnt('Neige')+' jour(s) de neige</span><span>🌧 '+(cnt('Pluie')+cnt('Pluie / neige'))+' jour(s) de pluie ou pluie et neige</span><span class="'+(cnt('Verglas / grésil')?'ice':'')+'">⚠ '+cnt('Verglas / grésil')+' jour(s) de verglas ou grésil</span><span class="'+(cnt('Poudrerie')+cnt('Glace (vent)')?'ice':'')+'">💨 '+cnt('Poudrerie')+' jour(s) de poudrerie · '+cnt('Glace (vent)')+' de glace par grand vent</span></div>';
 const names={'11':'nov.','12':'déc.','01':'janv.','02':'févr.','03':'mars','04':'avr.'};
 $('season-months').innerHTML=Object.entries(e.par_mois).map(([m,v])=>'<div><small>'+names[m]+'</small><strong>'+n(o.byMonth[m]||0)+'<span> / '+n(v)+'</span></strong></div>').join('');
 $('season-why').innerHTML='<ul>'+e.raisons.filter(r=>!EQ||!/déneigement|sorties|heures|abrasif|poudrerie|fonte/i.test(r)).map(r=>'<li>'+esc(r)+'</li>').join('')+'</ul><p class="footnote">'+(EQ?'':esc(e.regle_sorties)+' ')+esc(e.regle_verglas||'')+' '+(EQ?'':esc(e.regle_vent||''))+' Normale : '+esc(no.periode)+'. Prochaine révision : '+esc(e.prochaine_revision)+'.</p><p class="footnote">Sources : '+e.sources.map(s=>'<a href="'+esc(s.url)+'" target="_blank" rel="noopener">'+esc(s.nom)+' ↗</a>').join(' · ')+'</p>';
}
function renderWinter(){renderSeason();renderOpsLog();
 const rows=state.climate.records,months={};
 for(const r of rows){const m=r.date.slice(0,7);if(!months[m])months[m]={total:0,count:0};if(r.snow_cm!=null){months[m].total+=r.snow_cm;months[m].count++}}
 const max=Math.max(1,...Object.values(months).map(m=>m.total));
 $('monthly').innerHTML=Object.entries(months).map(([m,v])=>'<div class="month-row"><span>'+esc(new Intl.DateTimeFormat('fr-CA',{month:'long',timeZone:'America/Toronto'}).format(new Date(m+'-15T12:00:00Z')))+'</span><div class="bar"><span style="width:'+Math.max(v.total?2:0,v.total/max*100)+'%"></span></div><strong>'+n(v.total)+' cm</strong></div>').join('')||'<p class="empty">Les relevés seront ajoutés dès leur publication.</p>';
 const chosen=$('month-filter').value;$('month-filter').innerHTML='<option value="all">Tous les mois</option>'+Object.keys(months).map(m=>'<option value="'+m+'">'+m+'</option>').join('');if([...$('month-filter').options].some(o=>o.value===chosen))$('month-filter').value=chosen;
 renderWinterRows();
}
function renderWinterRows(){if(!state)return;const month=$('month-filter').value;const rows=state.climate.records.filter(r=>month==='all'||r.date.startsWith(month)).slice().reverse();$('winter-rows').innerHTML=rows.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+n(r.snow_cm)+(r.snow_cm!=null?' cm':'')+'</td><td>'+n(r.rain_mm)+(r.rain_mm!=null?' mm':'')+'</td><td>'+(r.depth_suspect?'<s title="'+esc('Lecture douteuse du capteur (aucune neige tombée) : '+n(r.depth_brut)+' cm')+'">'+n(r.depth_brut)+' cm</s>':n(r.depth_cm)+(r.depth_cm!=null?' cm':''))+'</td><td>'+esc(r.snow_cm==null?'Non disponible':r.snow_flag||'Valeur publiée')+'</td></tr>').join('')||'<tr><td colspan="5">Aucun relevé disponible.</td></tr>'}
function csv(){if(!state)return;const lines=['Date;Neige_cm;Pluie_mm;Neige_au_sol_cm;Indicateur;Source',...state.climate.records.map(r=>[r.date,r.snow_cm??'',r.rain_mm??'',r.depth_cm??'',r.snow_flag,r.source].map(x=>'"'+String(x).replaceAll('"','""')+'"').join(';'))];const blob=new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Saint-Prosper-hiver-'+state.climate.season+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function tab(name){curTab=name;if(!pendingRestore)saveUI();document.querySelectorAll('.view').forEach(e=>e.hidden=e.id!==name);document.querySelectorAll('[data-tab]').forEach(e=>{e.classList.toggle('active',e.dataset.tab===name);e.setAttribute('aria-current',e.dataset.tab===name?'page':'false')});if(name==='radar'){initRadar();setTimeout(()=>map?.invalidateSize(),100)}if(name==='operations'&&state){initMini()}if(name==='motoneige'&&state){initMotoMap()}}
const GEOMET='https://geo.weather.gc.ca/geomet',IEM='https://mesonet.agron.iastate.edu';
const RADAR_SETS={
 RADAR_1KM_RRAI:{obs:'RADAR_1KM_RRAI',extrap:'Radar_1km_RainPrecipRate-Extrapolation',cover:'RADAR_COVERAGE_RRAI.INV',model:'HRDPS.CONTINENTAL_RT'},
 RADAR_1KM_RSNO:{obs:'RADAR_1KM_RSNO',extrap:'Radar_1km_SnowPrecipRate-Extrapolation',cover:'RADAR_COVERAGE_RSNO.INV',model:'HRDPS.CONTINENTAL_RT'},
 Radar_1km_SfcPrecipType:{obs:'Radar_1km_SfcPrecipType',extrap:null,cover:'RADAR_COVERAGE_RRAI.INV',model:null}};
let frames=[],nexradScans=[],layersOn={},capsCache={};
function isoZ(t){return new Date(t).toISOString().replace('.000Z','Z')}
async function layerTimes(name){
 if(capsCache[name]&&Date.now()-capsCache[name].at<240000)return capsCache[name];
 const r=await fetch(GEOMET+'?service=WMS&version=1.3.0&request=GetCapabilities&layer='+name,{cache:'no-store'});if(!r.ok)throw Error('Radar non disponible');
 const xml=new DOMParser().parseFromString(await r.text(),'text/xml'),layer=[...xml.getElementsByTagName('Layer')].find(el=>[...el.children].some(c=>c.localName==='Name'&&c.textContent===name));
 const dims=layer?[...layer.getElementsByTagName('Dimension')]:[],dim=dims.find(el=>el.getAttribute('name')==='time'),ref=dims.find(el=>el.getAttribute('name')==='reference_time');if(!dim)throw Error('Heures non disponibles pour '+name);
 const parts=dim.textContent.trim().split('/');let times=[];
 if(parts.length===3){const start=Date.parse(parts[0]),end=Date.parse(parts[1]),m=/PT(?:(\d+)H)?(?:(\d+)M)?/.exec(parts[2]),step=m?((+m[1]||0)*3600+(+m[2]||0)*60)*1000:360000;for(let t=start;t<=end&&step;t+=step)times.push(t)}
 else times=dim.textContent.trim().split(',').map(t=>Date.parse(t.trim()));
 return capsCache[name]={times,ref:ref?.getAttribute('default')||null,at:Date.now()};
}
async function loadNexrad(){
 const end=new Date(),start=new Date(end-3.2*3600000),f=d=>d.toISOString().slice(0,16)+'Z';
 const r=await fetch(IEM+'/json/radar.py?operation=list&radar=CBW&product=N0B&start='+f(start)+'&end='+f(end));if(!r.ok)throw Error('Radar NOAA non disponible');
 nexradScans=((await r.json()).scans||[]).map(s=>Date.parse(s.ts));
}
async function radarCapabilities(){
 radarLayer=curLayer();$('radar-layer').value=radarLayer;const set=RADAR_SETS[radarLayer],obs=await layerTimes(set.obs);
 const last=obs.times.at(-1);frames=obs.times.filter(t=>t>=last-3*3600000).map(t=>({time:t,kind:'obs',layer:set.obs}));
 if(set.extrap){try{const ex=await layerTimes(set.extrap);ex.times.filter(t=>t>last).forEach(t=>frames.push({time:t,kind:'extrap',layer:set.extrap}))}catch{}}
 if(set.model){try{const md=await layerTimes(set.model),after=frames.at(-1).time;md.times.filter(t=>t>after&&t<=after+6*3600000).forEach(t=>frames.push({time:t,kind:'model',layer:set.model,ref:md.ref}))}catch{}}
 if($('radar-compare').checked){try{await loadNexrad()}catch(e){$('radar-error').textContent=e.message}}
 const idx=frames.findIndex(f=>f.time===last);$('radar-time').max=frames.length-1;$('radar-time').value=idx;$('radar-error').textContent='';
 if(Date.now()-last>30*60000)$('radar-error').textContent='Dernière image radar âgée de plus de 30 minutes.';
 showRadar();
}
function setLayer(key,layer){if(layersOn[key])map.removeLayer(layersOn[key]);layersOn[key]=layer;if(layer)layer.addTo(map)}
function nearestScan(t){let best=null;for(const s of nexradScans)if(Math.abs(s-t)<=7*60000&&(best==null||Math.abs(s-t)<Math.abs(best-t)))best=s;return best}
function showRadar(){
 if(!map||!frames.length)return;const f=frames[+$('radar-time').value],compare=$('radar-compare').checked,mix=+$('radar-mix').value/100;
 const lastObs=frames.filter(x=>x.kind==='obs').at(-1).time,eccOpacity=compare?1-mix:.75;
 const opts={layers:f.layer,format:'image/png',transparent:true,version:'1.3.0',time:isoZ(f.time),opacity:eccOpacity,attribution:'Radar © Environnement et Changement climatique Canada'};if(f.ref)opts.dim_reference_time=f.ref;
 const smooth=smoothOk(f);smoothOpacity=compare?1-mix:1;if(smoothLayer)smoothLayer.setOpacity(smoothOpacity);
 if(smooth){setLayer('main',null);showSmooth(f)}else{clearSmooth();const main=L.tileLayer.wms(GEOMET,{...opts,pane:'radarPane'});main.on('tileerror',()=>{$('radar-error').textContent='Une image n’a pas chargé. Vérifie la carte officielle.'});setLayer('main',main)}
 const set=RADAR_SETS[radarLayer];
 setLayer('cover',$('radar-cover').checked&&set.cover?L.tileLayer.wms(GEOMET,{layers:set.cover,format:'image/png',transparent:true,version:'1.3.0',time:isoZ(f.kind==='obs'?f.time:lastObs),opacity:.55}):null);
 let noaa='';
 if(compare&&f.kind==='obs'){const s=nearestScan(f.time);if(s){const d=new Date(s),ts=d.toISOString().slice(0,16).replace(/[-T:]/g,'');setLayer('nexrad',($('radar-smooth').checked?nexradSmooth:L.tileLayer)(IEM+'/cache/tile.py/1.0.0/ridge::CBW-N0B-'+ts+'/{z}/{x}/{y}.png',{opacity:mix,maxNativeZoom:10,pane:'radarPane',attribution:'NEXRAD KCBW © NOAA/NWS · IEM'}));noaa=' · NOAA '+local(s,{month:undefined,day:undefined})}else{setLayer('nexrad',null);noaa=' · NOAA : pas d’image à cette heure'}}
 else{setLayer('nexrad',null);if(compare)noaa=' · NOAA : pas de prévision'}
 const label=f.kind==='obs'?'Observé':f.kind==='extrap'?'Prévision radar (extrapolation)':'Modèle HRDPS';
 $('radar-date').textContent=label+' · '+local(f.time)+noaa;$('radar-date').className=f.kind==='obs'?'':'forecast';
 $('radar-legend').hidden=smooth;$('radar-legend2').innerHTML=smooth?smoothLegend(/SNO|Snow/.test(f.layer)):'';if(!smooth)$('radar-legend').src=GEOMET+'?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image/png&layer='+f.layer;
}
const RADAR_LUT_HEX="3500503700533900563b00593d005c40006042006344006646006948006c4a006f4c00734e007650007953007c55007f5700825900855b00895d008c5f008f61009263009566009868029b6a049d6c069f6e08a1700ba3720da5740fa77711a97913ab7b15ae7d17b07f19b2811cb4831eb68520b88722ba8a24bc8c26bf8e28c1902ac3922cc5942fc79631c99833cb9d31c9a12fc7a52dc5a92bc3ae29c1b227bfb625bcba23babf20b8c31eb6c71cb4cb1ab2cf18b0d416aed814abdc12a9e010a7e50ea5e90ca3ed0aa1f1089ff6069dfa049bfe0298fe0292fe028cfe0285fe027ffe0279fe0172fe016cfe0166fe015ffe0159fe0153fe014cfe0146fe0140fe0139fe0133fe012cfe0026fe0020fe0019fe0013fe000dfe0006fe0000fe0400fe0800fe0d00fe1100fe1500fe1900fe1e00fe2200fe2600fe2a00fe2f00fe3300fe3700fe3b00fe4000fe4400fe4800fe4c00fe5000fe5500fe5900fe5d00fe6100fe6600fe6800fe6a00fe6c00fe6e00fe7000fe7200fe7400fe7700fe7900fe7b00fe7d00fe7f00fe8100fe8300fe8500fe8700fe8a00fe8c00fe8e00fe9000fe9200fe9400fe9600fe9800fe9b00fe9d00fe9f00fea100fea300fea500fea700fea900feab00feae00feb000feb200feb400feb600feb800feba00febc00febf00fec100fec300fec500fec700fec900fecb00fecd00fecf00fed200fed400fed600fed800feda00fedc00fede00fee000fee200fee500fee700fee900feeb00feed00feef00fef100fef300fef600fef800fefa00fefc00fefe00f3f800e9f100deeb00d4e500c9de00bfd800b4d200a9cb009fc50094bf008ab8007fb20074ab006aa5005f9f005598004a9200408c003585002a7f002079001572000b6c00006600006800006a00006c00006e00007000007200007400007700007900007b00007d00007f00008100008300008500008700008a00008c00008e00009000009200009400009600009800009b00009d00009f0000a10000a30000a50000a70000a90000ab0000ae0000b00000b20000b40000b60000b80000ba0000bc0000bf0000c10000c30000c50000c70000c90000cb0000cd0400cf0800d20d00d41100d61500d81900da1e00dc2200de2600e02a00e22f00e53300e73700e93b00eb4000ed4400ef4800f14c00f35000f65500f85900fa5d00fc6100fe6600fa6c00f67200f17900ed7f00e98500e58c00e09200dc9800d89f00d4a500cfab00cbb200c7b800c3bf00bfc500bacb00b6d200b2d800aede00a9e500a5eb00a1f1009df80098fe069bfe0d9dfe139ffe19a1fe20a3fe26a5fe2ca7fe33a9fe39abfe40aefe46b0fe4cb2fe53b4fe59b6fe5fb8fe66bafe6cbcfe72bffe79c1fe7fc3fe85c5fe8cc7fe92c9fe98cbfe8fbff0",RADAR_LUT_RAIN=[198.328,195.027,191.781,188.588,185.449,182.362,179.327,176.342,173.406,170.52,167.681,164.89,162.146,158.119,154.182,151.616,149.092,146.61,144.17,141.77,139.41,137.09,134.808,131.461,128.187,126.054,124.503,123.515,122.534,121.562,120.597,119.639,118.69,117.748,116.813,115.426,114.053,113.148,112.25,111.359,110.475,109.598,108.728,107.865,107.009,106.159,105.317,104.066,102.829,102.012,101.203,100.399,99.206,97.638,96.094,94.574,92.343,90.158,88.733,87.33,85.949,84.59,83.252,81.936,80.64,79.365,78.11,76.875,75.659,74.463,73.286,71.556,69.864,68.759,67.672,66.602,65.549,64.512,63.458,62.652,62.121,61.595,61.073,60.555,60.042,59.533,59.028,58.528,58.032,57.54,57.052,56.569,56.089,55.614,55.142,54.443,53.752,53.296,52.845,52.175,51.512,51.075,50.643,50.213,49.603,48.819,48.047,47.287,46.539,45.803,45.079,44.366,43.665,42.974,42.295,41.626,40.968,40.32,39.682,38.746,37.531,36.643,36.063,35.493,34.932,34.38,33.836,33.301,32.774,32.256,31.836,31.511,31.189,30.87,30.554,30.242,29.933,29.627,29.324,29.024,28.728,28.434,28.143,27.572,27.01,26.734,26.461,26.19,25.923,25.658,25.395,25.136,24.879,24.624,24.373,24.124,23.827,23.484,23.147,22.814,22.486,22.163,21.844,21.53,21.068,20.615,20.318,19.882,19.455,19.175,18.899,18.627,18.36,18.096,17.836,17.579,17.326,17.077,16.832,16.59,16.351,16.116,15.918,15.755,15.594,15.435,15.199,14.966,14.813,14.662,14.512,14.29,14.072,13.928,13.785,13.644,13.505,13.367,13.23,13.095,12.961,12.829,12.698,12.568,12.439,12.312,12.186,11.989,11.751,11.588,11.427,11.268,11.112,10.958,10.805,10.581,10.362,10.218,10.076,9.936,9.798,9.662,9.528,9.395,9.265,9.136,9.01,8.884,8.7,8.52,8.401,8.285,8.17,8.056,7.902,7.708,7.52,7.336,7.157,6.896,6.644,6.482,6.323,6.169,6.018,5.871,5.727,5.587,5.451,5.317,5.124,4.937,4.816,4.698,4.583,4.471,4.362,4.255,4.151,4.05,3.951,3.854,3.76,3.623,3.491,3.405,3.322,3.241,3.162,3.084,3.009,2.9,2.794,2.725,2.659,2.594,2.53,2.468,2.408,2.349,2.292,2.236,2.181,2.128,2.076,2.025,1.975,1.904,1.834,1.789,1.745,1.703,1.661,1.601,1.542,1.505,1.468,1.432,1.397,1.363,1.329,1.297,1.265,1.234,1.204,1.175,1.146,1.118,1.091,1.064,1.038,0.986,0.884,0.814,0.72,0.636,0.586,0.54,0.497,0.458,0.422,0.388,0.358,0.33,0.303,0.28,0.257,0.237,0.218,0.201,0.185,0.171,0.157,0.145,0.133,0.123,0.113],RADAR_LUT_SNOW=[19.754,19.271,18.8,18.34,17.892,17.454,17.027,16.611,16.205,15.809,15.422,15.045,14.677,14.143,13.627,13.293,12.968,12.651,12.342,12.04,11.746,11.459,11.178,10.772,10.378,10.125,9.949,9.847,9.746,9.647,9.548,9.451,9.354,9.258,9.164,9.024,8.886,8.795,8.705,8.616,8.528,8.441,8.354,8.269,8.184,8.101,8.018,7.895,7.775,7.695,7.616,7.539,7.446,7.339,7.233,7.129,6.976,6.826,6.728,6.631,6.536,6.442,6.349,6.258,6.168,6.08,5.992,5.906,5.821,5.737,5.655,5.534,5.415,5.337,5.26,5.184,5.11,5.036,4.962,4.905,4.867,4.83,4.793,4.756,4.72,4.683,4.648,4.612,4.577,4.541,4.507,4.472,4.438,4.404,4.37,4.32,4.27,4.238,4.205,4.157,4.109,4.078,4.046,4.015,3.98,3.939,3.899,3.859,3.819,3.78,3.742,3.703,3.665,3.628,3.591,3.554,3.518,3.482,3.446,3.394,3.325,3.274,3.24,3.207,3.174,3.142,3.11,3.078,3.047,3.015,2.978,2.936,2.893,2.852,2.811,2.77,2.731,2.691,2.653,2.614,2.577,2.54,2.503,2.432,2.362,2.328,2.295,2.262,2.229,2.197,2.166,2.135,2.104,2.074,2.044,2.015,1.99,1.969,1.949,1.929,1.91,1.89,1.871,1.852,1.823,1.795,1.777,1.75,1.723,1.706,1.688,1.671,1.654,1.637,1.62,1.604,1.587,1.571,1.555,1.539,1.523,1.508,1.489,1.468,1.447,1.426,1.395,1.365,1.346,1.326,1.307,1.279,1.252,1.234,1.216,1.198,1.181,1.164,1.147,1.131,1.115,1.099,1.083,1.067,1.052,1.037,1.022,1.001,0.985,0.976,0.966,0.956,0.947,0.938,0.928,0.915,0.901,0.892,0.883,0.875,0.866,0.857,0.849,0.841,0.832,0.824,0.816,0.808,0.796,0.784,0.776,0.769,0.761,0.754,0.745,0.734,0.723,0.713,0.703,0.688,0.673,0.663,0.654,0.644,0.635,0.626,0.617,0.608,0.599,0.591,0.578,0.565,0.557,0.549,0.541,0.534,0.526,0.518,0.511,0.504,0.495,0.487,0.478,0.465,0.452,0.444,0.436,0.428,0.42,0.413,0.405,0.394,0.384,0.377,0.37,0.363,0.357,0.35,0.344,0.338,0.332,0.326,0.32,0.314,0.308,0.303,0.298,0.291,0.285,0.281,0.277,0.273,0.269,0.263,0.258,0.254,0.25,0.247,0.243,0.24,0.236,0.233,0.229,0.226,0.223,0.22,0.217,0.213,0.21,0.207,0.204,0.199,0.193,0.188,0.181,0.175,0.17,0.166,0.162,0.158,0.154,0.15,0.147,0.143,0.14,0.136,0.133,0.13,0.127,0.123,0.12,0.117,0.115,0.112,0.109,0.106,0.104];
// Radar lissé (style « Flightradar24 ») : l'image d'Environnement Canada est relue couleur par couleur pour
// retrouver l'intensité (mm/h ou cm/h, d'après la légende officielle), lissée, puis recolorée en dégradé continu
// bleu -> vert -> jaune -> orange -> rouge. Mêmes données, seulement l'apparence change.
const HRDPS_LUT_HEX="7f00008300008700008c00009000009400009900009d0000a10000a60000aa0000ae0000b30000b70000bc0000c00000c40000c90000cd0000d10000d60000da0000de0000e30000e70000e80400e90800ea0d00eb1100ec1500ed1900ed1d00ee2200ef2600f02a00f12e00f23200f33600f43b00f53f00f64300f74700f84b00f85000f95400fa5800fb5c00fc6000fd6500fd6a00fd6f00fd7500fd7a00fd7f00fd8400fd8a00fd8f00fd9400fd9a00fd9f00fda400fdaa00fdaf00fdb400fdba00fdbf00fdc400fdca00fdcf00fdd400fdd900fddf00fde400f9e504f5e608f0e70dece811e8e915e4ea19e0eb1ddbec22d7ed26d3ee2acff02ecbf132c7f236c2f33bbef43fbaf543b6f647b2f74badf850a9f954a5fa58a1fb5c9dfc6098fd6593fd6a8efd6f88fd7583fd7a7efd7f79fd8473fd8a6efd8f69fd9463fd9a5efd9f59fda453fcaa4efcaf49fcb443fcba3efcbf39fcc433fcca2efccf29fcd424fcd91efcdf19fce418f7e517f1e616ece715e7e814e2e913dcea12d7eb11d2ec10cded0fc7ee0dc2f00cbdf10bb7f20ab2f309adf408a8f507a2f6069df70598f80493f9038dfa0288fb0183fc007efd0078fc0073fb006efa0069f90063f8005ef80059f70054f6004ef50049f40044f3003ff2003af10034f0002fef002aee0025ed001fed001aec0015eb0010ea000ae90005e80000e70000e30000de0000da0000d60000d10000cd0000c90000c40000c00000bc0000b70000b30000ae0000aa0000a60000a100009d00009900009400009000008c00008700008300007f000078",HRDPS_LUT_VAL=[49.5045,48.5281,47.102,45.2624,43.4946,41.7959,40.1635,38.9793,37.8337,36.3561,34.9362,33.5718,32.2606,31.3094,30.3892,29.2024,28.0619,26.9659,26.1708,25.4017,24.4096,23.4562,22.5401,21.6598,20.6093,19.7015,19.1166,18.549,17.9984,17.5956,17.2029,16.6922,16.1966,15.7158,15.2492,14.908,14.5752,14.1425,13.7227,13.3153,13.0173,12.7268,12.349,11.9823,11.6266,11.2815,11.029,10.7828,10.3074,9.8474,9.5487,9.3303,9.1175,8.8409,8.5727,8.3126,8.1225,7.9372,7.6964,7.463,7.2366,7.017,6.8566,6.7001,6.4969,6.2998,6.1087,5.9234,5.7879,5.6559,5.4843,5.3179,5.1173,4.8288,4.5025,4.1982,3.9145,3.6499,3.4628,3.2862,3.0641,2.857,2.664,2.4839,2.3566,2.2364,2.0853,1.9443,1.8129,1.72,1.6323,1.522,1.4191,1.3232,1.2338,1.1705,1.0733,0.9851,0.9558,0.9275,0.9067,0.8865,0.8601,0.8346,0.8098,0.7917,0.774,0.7511,0.7288,0.7071,0.6861,0.6708,0.6558,0.6363,0.6174,0.5991,0.5813,0.5683,0.5556,0.5391,0.5154,0.4829,0.4581,0.4348,0.4054,0.378,0.3524,0.3344,0.3173,0.2959,0.2759,0.2572,0.2399,0.2276,0.216,0.2014,0.1877,0.1751,0.1632,0.1549,0.147,0.137,0.1278,0.1191,0.1092,0.1005,0.097,0.0942,0.0914,0.0893,0.0873,0.0847,0.0822,0.0798,0.0774,0.0757,0.074,0.0718,0.0697,0.0676,0.0661,0.0646,0.0627,0.0608,0.059,0.0573,0.056,0.0547,0.0523,0.0497,0.0466,0.0441,0.0418,0.0389,0.0362,0.0337,0.032,0.0303,0.0282,0.0263,0.0245,0.0228,0.0216,0.0205,0.019,0.0177,0.0165,0.0154,0.0146,0.0138,0.0128,0.012,0.0111,0.0106];
const NEXRAD_LUT_HEX="3a67b5012020013030023f40024f50025f60036f70037e80038e90049ea004aeb004bdc005cdd005dde005ecf06300d66900db7200dd7900e28300e88800ea9300ef9b00f4a400f7ac00fcb200ffe10be3e416e6e720e9ea2beced36eff040f1f34bf4f656f7f960fafc6bfdff75ffff92ffff9dffffa8ffffb3ffffbeffffc9ffffd4ffffdfffffeafffff5ff7100007800007f00008600008d00009400009b0000a30000aa0000b10000b80000bf0000c60000cd0000d50000dc0000e30000ea0000f10000f80000ff0000ff8000ff8500ff8a00ff8f00ff9400ff9900ff9e00ffa200ffa700ffac00ffb100ffb600ffbb00ffc000ffc400ffc900ffce00ffd300ffd800ffdd00ffe200ead204d6c704c1bd05adb20598a806849d066f92075b8807467d083273081d6809095e0908620a08660b096b0b096f0c09730c0a770d0a7c0d0a800e0b840e0b880f0b8d0f0c91100c95100c99110d9e110da2120da6120eab130eaf130eb3140fb7140fbc150fc01510c41610c81610cd1711d11711d51835d65b3cd66d43d67e4bd69052d6a259d6b361d6c568d6d76fd6e86ad0e467c9e065c2dc62bbd860b4d45eadcf5ba6cb599fc75699c35492bf518bbb4f84b64d7db24a76ae486faa4568a64361a2415b9e435e9f4761a04b64a14f67a2536aa3576da45b70a65f73a76376a86779a96c7daa7080ab7483ac7886ae7c89af808cb0848fb18892b28c95b39098b4949bb5919ab4949db497a0b49aa2b49da5b4a0a8b4a4abb4a7aeb4aab0b4adb3b4b0b6b4b3b9b4b6bbb4b9beb4bdc1b4c0c4b4c3c7b4c6c9b4c9ccb4cccfb4cfd2b4d2d4b4ccd0afcacdaac7caa6c4c7a2c2c49dbfc199bdbe94babb90b7b88cb5b587b2b283b0af7eadac7aaaa976a8a671a5a36da3a068a09d649d9a609b975b989457969153938d75928b7791897990877b8f857c8e837e8d81808c7f828b7d848a7b8589798788778987758b86738d85718f846e90836c92",NEXRAD_LUT_DBZ=[81.5,81,80.5,80.1,79.6,79.1,78.6,78.3,77.8,77.3,76.9,76.4,75.9,75.4,75.1,74.6,74.1,73.7,73.2,72.7,72.2,71.8,71.3,71,70.5,70,69.5,69,68.6,68.1,67.8,67.3,66.8,66.3,65.9,65.4,64.9,64.4,63.9,63.6,63.1,62.7,62.2,61.7,61.2,60.7,60.4,59.5,59,58.5,58,57.6,57.1,56.6,56.3,55.8,55.3,54.8,54.4,53.9,53.4,53.1,52.6,52.1,51.6,51.2,50.7,50.2,49.7,49.3,48.9,48.5,48,47.5,47,46.5,46.1,45.7,45.3,44.8,44.3,43.8,43.4,42.9,42.4,41.9,41.6,41.1,40.6,40.2,39.7,39.2,38.7,38.4,37.9,37.4,37,36.5,36,35.5,35.1,34.6,34.3,33.8,33.3,32.8,32.3,31.9,31.4,31.1,30.6,30.1,29.6,29.1,28.7,28.2,27.7,27.2,26.9,26.4,26,25.5,25,24.5,24,23.7,23.2,22.8,22.3,21.8,21.3,20.9,20.4,19.9,19.6,19.1,18.6,18.1,17.7,17.2,16.7,16.4,15.9,15.4,14.9,14.5,14,13.5,13,12.6,12.2,11.8,11.3,10.8,10.3,9.8,9.4,9,8.6,8.1,7.6,7.1,6.6,6.2,5.7,5.2,4.9,4.4,3.9,3.5,3,2.5,2,1.7,1.2,0.7,0.3,-0.2,-0.7,-1.2,-1.6,-2.1,-2.4,-2.9,-3.4,-3.9,-4.4,-4.8,-5.3,-5.6,-6.1,-6.6,-7.1,-7.6,-8,-8.5,-9,-9.5,-9.8,-10.3,-10.7,-11.2,-11.7,-12.2,-12.7,-13,-13.5,-13.9,-14.4,-14.9,-15.4,-15.9,-16.3,-16.8,-17.1,-17.6,-18.1,-18.6,-19,-19.5,-20,-20.3,-20.8,-21.3,-21.8,-22.2,-22.7,-23.2,-23.7,-24.1,-24.5,-24.9,-25.4,-25.9,-26.4,-26.9,-27.3,-27.7];
const hexCols=h=>{const c=[];for(let i=0;i<h.length;i+=6)c.push([parseInt(h.slice(i,i+2),16),parseInt(h.slice(i+2,i+4),16),parseInt(h.slice(i+4,i+6),16)]);return c};
const LUTS={rain:{cols:hexCols(RADAR_LUT_HEX),vals:RADAR_LUT_RAIN,memo:new Map()},snow:{cols:hexCols(RADAR_LUT_HEX),vals:RADAR_LUT_SNOW,memo:new Map()},
 hrdps:{cols:hexCols(HRDPS_LUT_HEX),vals:HRDPS_LUT_VAL,memo:new Map()},
 nexrad:{cols:hexCols(NEXRAD_LUT_HEX),vals:NEXRAD_LUT_DBZ.map(z=>z<5?0:Math.pow(Math.pow(10,z/10)/200,1/1.6)),memo:new Map()}}; // Marshall-Palmer : Z = 200 R^1,6
const SMOOTH_STOPS=[[0.1,[95,150,230,.45]],[0.3,[50,110,215,.62]],[0.6,[35,165,95,.72]],[1.2,[60,180,60,.76]],[2.5,[165,200,40,.8]],[4,[255,215,40,.85]],[7,[255,150,30,.88]],[14,[230,50,35,.9]],[28,[170,15,50,.92]],[50,[215,60,215,.92]]];
const SMOOTH_RAMP=(()=>{ // 256 teintes sur une échelle logarithmique de 0,05 à 80 mm/h
 const out=new Uint8ClampedArray(256*4),lo=Math.log(0.05),hi=Math.log(80);
 for(let i=0;i<256;i++){const v=Math.exp(lo+(hi-lo)*i/255);let c;
  if(v<SMOOTH_STOPS[0][0]){const t=Math.max(0,(Math.log(v)-lo)/(Math.log(SMOOTH_STOPS[0][0])-lo));c=[...SMOOTH_STOPS[0][1].slice(0,3),SMOOTH_STOPS[0][1][3]*t*t]}
  else{let j=SMOOTH_STOPS.findIndex(s=>s[0]>v);if(j<0)c=SMOOTH_STOPS.at(-1)[1];else{const [a,ca]=SMOOTH_STOPS[j-1],[b,cb]=SMOOTH_STOPS[j],t=(Math.log(v)-Math.log(a))/(Math.log(b)-Math.log(a));c=ca.map((x,k)=>x+(cb[k]-x)*t)}}
  out.set([c[0],c[1],c[2],Math.round(c[3]*255)],i*4)}
 return out})();
const smoothCache=new Map();let smoothLayer=null,smoothToken=0;
function lutValue(r,g,b,T){const k=(r<<16)|(g<<8)|b;let v=T.memo.get(k);if(v!==undefined)return v;let best=1e9;v=0;const memo=T.memo,vals=T.vals;
 for(let i=0;i<T.cols.length;i++){const c=T.cols[i],d=(c[0]-r)**2+(c[1]-g)**2+(c[2]-b)**2;if(d<best){best=d;v=vals[i]}}
 if(best>900)v=0;memo.set(k,v);return v}
async function smoothFrame(f,m=map){
 const size=m.getSize(),b=m.getBounds(),crs=m.options.crs,sw=crs.project(b.getSouthWest()),ne=crs.project(b.getNorthEast());
 const key=m.getContainer().id+'|'+f.layer+'|'+(f.time||f.stamp)+'|'+m.getZoom()+'|'+b.toBBoxString()+'|'+size.x;if(smoothCache.has(key))return smoothCache.get(key);
 // Grille d'environ 1 km (résolution du radar), jamais plus fine que l'écran.
 const cosLat=Math.cos(m.getCenter().lat*Math.PI/180),kmW=(ne.x-sw.x)*cosLat/1000,kmH=(ne.y-sw.y)*cosLat/1000;
 const gw=Math.max(32,Math.min(size.x,Math.round(kmW))),gh=Math.max(32,Math.min(size.y,Math.round(kmH)));
 const url=GEOMET+'?service=WMS&version=1.3.0&request=GetMap&format=image/png&transparent=true&styles='+(f.kind==='model'?'PRECIPPRTMMH-LINEAR':'')+'&crs=EPSG:3857&layers='+f.layer+(f.time?'&time='+isoZ(f.time):'')+(f.ref?'&dim_reference_time='+f.ref:'')+'&bbox='+[sw.x,sw.y,ne.x,ne.y].map(v=>v.toFixed(0)).join(',')+'&width='+gw+'&height='+gh;
 const r=await fetch(url);if(!r.ok)throw Error('Image radar non disponible');const bmp=await createImageBitmap(await r.blob());
 const cv=document.createElement('canvas');cv.width=gw;cv.height=gh;const cx=cv.getContext('2d',{willReadFrequently:true});cx.drawImage(bmp,0,0);
 const px=cx.getImageData(0,0,gw,gh).data,model=f.kind==='model',snow=model?radarLayer==='RADAR_1KM_RSNO':/SNO|Snow/.test(f.layer),T=model?LUTS.hrdps:snow?LUTS.snow:LUTS.rain;
 let g=new Float32Array(gw*gh);
 for(let i=0,p=0;i<g.length;i++,p+=4)if(px[p+3]>40)g[i]=lutValue(px[p],px[p+1],px[p+2],T)*(snow&&!model?2:snow?2:1); // neige : cm/h ×2 ≈ intensité radar de la pluie
 // Lissage léger 3×3 (1-2-1), une passe : on garde le détail du radar, sans blocs de 1 km.
 for(let pass=0;pass<1;pass++){const o=new Float32Array(g.length);
  for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){let s=0,w=0;for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=gh)continue;for(let dx=-1;dx<=1;dx++){const xx=x+dx;if(xx<0||xx>=gw)continue;const k=(2-Math.abs(dx))*(2-Math.abs(dy));s+=g[yy*gw+xx]*k;w+=k}}o[y*gw+x]=s/w}
  g=o}
 // Rendu à la taille de l'écran : interpolation bilinéaire, puis dégradé continu.
 const W=size.x,H=size.y,out=document.createElement('canvas');out.width=W;out.height=H;const ox=out.getContext('2d'),im=ox.createImageData(W,H),d=im.data;
 const lo=Math.log(0.05),sc=255/(Math.log(80)-lo);
 for(let y=0;y<H;y++){const gy=Math.min(gh-1.001,Math.max(0,(y+.5)*gh/H-.5)),y0=gy|0,fy=gy-y0;
  for(let x=0;x<W;x++){const gx=Math.min(gw-1.001,Math.max(0,(x+.5)*gw/W-.5)),x0=gx|0,fx=gx-x0,i=y0*gw+x0;
   const v=(g[i]*(1-fx)+g[i+1]*fx)*(1-fy)+(g[i+gw]*(1-fx)+g[i+gw+1]*fx)*fy;if(v<0.05)continue;
   const k=Math.min(255,Math.max(0,Math.round((Math.log(v)-lo)*sc)))*4,o=(y*W+x)*4;d[o]=SMOOTH_RAMP[k];d[o+1]=SMOOTH_RAMP[k+1];d[o+2]=SMOOTH_RAMP[k+2];d[o+3]=SMOOTH_RAMP[k+3]}}
 ox.putImageData(im,0,0);
 const blob=await new Promise(res=>out.toBlob(res)),res={url:URL.createObjectURL(blob),bounds:b};
 smoothCache.set(key,res);if(smoothCache.size>40){const [k0,v0]=smoothCache.entries().next().value;URL.revokeObjectURL(v0.url);smoothCache.delete(k0)}
 return res}
async function showSmooth(f){const tok=++smoothToken;
 try{const r=await smoothFrame(f);if(tok!==smoothToken)return;
  const lay=L.imageOverlay(r.url,r.bounds,{pane:'radarPane',interactive:false,opacity:smoothOpacity,attribution:'Radar © Environnement et Changement climatique Canada'});
  lay.addTo(map);if(smoothLayer)map.removeLayer(smoothLayer);smoothLayer=lay;
  // Images suivantes préparées d'avance pour une animation fluide.
  const i=frames.indexOf(f);for(const n of [1,2])if(frames[i+n]&&smoothOk(frames[i+n]))smoothFrame(frames[i+n]).catch(()=>{});
 }catch(e){if(tok===smoothToken)$('radar-error').textContent=e.message}}
let smoothOpacity=1;
// Tuiles NEXRAD recolorées au même dégradé (réflectivité dBZ -> mm/h, Marshall-Palmer), sans lissage.
function nexradSmooth(url,opts){const lay=L.gridLayer({...opts,tileSize:256});
 lay.createTile=function(c,done){const cv=document.createElement('canvas');cv.width=cv.height=256;const img=new Image();img.crossOrigin='anonymous';
  const z=Math.min(c.z,10),k=2**(c.z-z),x0=Math.floor(c.x/k),y0=Math.floor(c.y/k);
  img.onload=()=>{const cx=cv.getContext('2d',{willReadFrequently:true});cx.imageSmoothingEnabled=false;const sw=256/k;cx.drawImage(img,(c.x-x0*k)*sw,(c.y-y0*k)*sw,sw,sw,0,0,256,256);
   const im=cx.getImageData(0,0,256,256),d=im.data,lo=Math.log(0.05),sc=255/(Math.log(80)-lo);
   for(let p=0;p<d.length;p+=4){if(d[p+3]<40){d[p+3]=0;continue}const v=lutValue(d[p],d[p+1],d[p+2],LUTS.nexrad);if(v<0.05){d[p+3]=0;continue}
    const q=Math.min(255,Math.max(0,Math.round((Math.log(v)-lo)*sc)))*4;d[p]=SMOOTH_RAMP[q];d[p+1]=SMOOTH_RAMP[q+1];d[p+2]=SMOOTH_RAMP[q+2];d[p+3]=SMOOTH_RAMP[q+3]}
   cx.putImageData(im,0,0);done(null,cv)};
  img.onerror=()=>done(null,cv);img.src=url.replace('{z}',z).replace('{x}',x0).replace('{y}',y0);return cv};
 return lay}
function clearSmooth(){smoothToken++;if(smoothLayer){map.removeLayer(smoothLayer);smoothLayer=null}}
const smoothOk=f=>$('radar-smooth')?.checked&&(f.kind==='model'?radarLayer!=='Radar_1km_SfcPrecipType':/RRAI|RSNO|RainPrecipRate|SnowPrecipRate/.test(f.layer));
function smoothLegend(snow){const u=snow?' cm/h':' mm/h',k=snow?.5:1,stops=SMOOTH_STOPS.map(s=>s[0]);
 return '<div class="smooth-legend"><span class="bar" style="background:linear-gradient(90deg,'+SMOOTH_STOPS.map((s,i)=>'rgba('+s[1].slice(0,3).join(',')+','+Math.max(.55,s[1][3])+') '+Math.round(i/(SMOOTH_STOPS.length-1)*100)+'%').join(',')+')"></span><span class="ticks">'+stops.map(v=>'<i>'+n(Math.round(v*k*10)/10)+'</i>').join('')+'</span><small>Intensité'+u+' · dégradé lissé à partir du radar d’Environnement Canada</small></div>'}
async function initRadar(){if(map)return;if(typeof L==='undefined'){$('radar-error').textContent='Carte non disponible. Ouvre le radar officiel avec le lien ci-dessous.';return}map=L.map('map').setView([46.214,-70.486],8);map.createPane('radarPane').style.zIndex=420;map.createPane('labelPane').style.zIndex=440;map.getPane('labelPane').style.pointerEvents='none';
 const ESRI='https://server.arcgisonline.com/ArcGIS/rest/services/';
 L.tileLayer(ESRI+'World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:16,attribution:'Satellite © Esri, Maxar, Earthstar Geographics'}).addTo(map);
 L.tileLayer(ESRI+'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',{maxZoom:16,opacity:.7,pane:'labelPane'}).addTo(map);
 L.tileLayer(ESRI+'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',{maxZoom:16,pane:'labelPane'}).addTo(map);map.createPane('pointPane').style.zIndex=450;
 map.on('moveend',()=>{const f=frames[+$('radar-time').value];if(f&&smoothLayer&&smoothOk(f)&&!$('radar-compare').checked)showSmooth(f)});L.circleMarker([46.214,-70.486],{radius:7,color:'#fff',weight:2,fillColor:'#ffc766',fillOpacity:1,pane:'pointPane'}).addTo(map).bindPopup('Saint-Prosper · seuil de '+(state.plan_config?.seuil_cm||2)+' cm');L.circleMarker([46.039,-67.806],{radius:5,color:'#fff',weight:1,fillColor:'#8ac7eb',fillOpacity:1,pane:'pointPane'}).addTo(map).bindPopup('Radar NOAA KCBW · Caribou (Maine)');try{await radarCapabilities()}catch(e){$('radar-error').textContent=e.message+' · consulter le lien officiel.'}}
function stopRadar(){clearInterval(timer);timer=null;$('radar-play').textContent='▶ Animer'}
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{stopRadar();tab(b.dataset.tab)}));
$('refresh').addEventListener('click',load);$('month-filter').addEventListener('change',renderWinterRows);$('csv').addEventListener('click',csv);
$('radar-layer').addEventListener('change',async e=>{stopRadar();radarLayer=e.target.value;radarPicked=true;initMini();try{await radarCapabilities()}catch(err){$('radar-error').textContent=err.message}});
$('radar-time').addEventListener('input',()=>{stopRadar();showRadar()});$('radar-mix').addEventListener('input',showRadar);$('radar-cover').addEventListener('change',showRadar);$('radar-smooth').addEventListener('change',showRadar);$('radar-compare').addEventListener('change',async()=>{$('radar-mix-wrap').hidden=!$('radar-compare').checked;if($('radar-compare').checked){try{await loadNexrad()}catch(e){$('radar-error').textContent=e.message}}showRadar()});$('radar-home').addEventListener('click',()=>map?.setView([46.214,-70.486],8));
$('radar-play').addEventListener('click',()=>{if(timer){stopRadar();return}if(!frames.length)return;$('radar-play').textContent='Ⅱ Pause';timer=setInterval(()=>{$('radar-time').value=(+$('radar-time').value+1)%frames.length;showRadar()},1100)});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopRadar();else load()});setInterval(()=>{if(!document.hidden){load();if(map&&!$('radar').hidden)radarCapabilities().catch(()=>{})}},300000);
if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{});
 // Nouvelle version publiée : recharger une fois pour l'afficher tout de suite.
 let reloaded=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!reloaded){reloaded=true;location.reload()}})}
const VAPID_PUBLIC='BPaBeYPCMQ81QiCRF-FnyjtmV1Xm9PaMKuPGvMblz5ACoCVPS6SLSTq_NAbUTUSn7HNWwpMyuLq4xsxqnGE0Eb4',REG_URL='https://ntfy.sh/dulac-deneigement-inscriptions-k7p2';
function b64u(s){const p='='.repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0))}
const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent),standalone=window.navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
async function pushState(){
 if(isIOS&&!standalone)return 'ios-browser';
 if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))return 'unsupported';
 const reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();
 return sub?'on':Notification.permission==='denied'?'denied':'off';
}
async function renderPush(){
 let s;try{s=await pushState()}catch{s='unsupported'}
 const help={'ios-browser':'Sur iPhone, ajoute d’abord le site à l’écran d’accueil (Partager → « Sur l’écran d’accueil »), puis ouvre-le depuis l’icône.','unsupported':'Ce navigateur ne permet pas les notifications.','denied':'Les notifications sont bloquées pour ce site : les réactiver dans les réglages du téléphone.','off':'Pas encore activées sur ce téléphone.','on':'Activées sur ce téléphone.'}[s];
 $('push-help').textContent=help;$('push-tag').textContent=s==='on'?'Activées':'Désactivées';$('push-tag').className='tag '+(s==='on'?'green':'');
 $('push-on').hidden=s==='on';$('push-on').disabled=s!=='off';$('push-off').hidden=s!=='on';$('push-label').hidden=s==='on';
 let dismissed=false;try{dismissed=localStorage.getItem('push-banner-off')==='1'}catch{}
 $('push-banner').hidden=!(s==='off'||s==='ios-browser')||dismissed;
}
async function enablePush(){
 try{
  if(await pushState()==='ios-browser'){tab('sources');$('push-panel').scrollIntoView({behavior:'smooth'});return}
  const perm=await Notification.requestPermission();if(perm!=='granted'){await renderPush();return}
  const reg=await navigator.serviceWorker.ready;
  const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(VAPID_PUBLIC)});
  const r=await fetch(REG_URL,{method:'POST',body:JSON.stringify({action:'add',subscription:sub.toJSON(),label:$('push-label').value.trim()})});
  if(!r.ok)throw Error('Inscription non transmise');
  reg.showNotification('Notifications activées sur ce téléphone',{body:'Le robot confirmera à sa prochaine mise à jour.',icon:'icon.svg'});
 }catch(e){$('push-help').textContent='Activation impossible : '+e.message}
 renderPush();
}
async function disablePush(){
 try{const reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();if(sub){await fetch(REG_URL,{method:'POST',body:JSON.stringify({action:'remove',subscription:sub.toJSON()})}).catch(()=>{});await sub.unsubscribe()}}catch{}
 renderPush();
}
$('push-on').addEventListener('click',enablePush);$('push-banner-on').addEventListener('click',enablePush);$('push-off').addEventListener('click',disablePush);
renderPush();
function spark(series){
 const pts=series.filter(s=>s.depth_cm!=null);if(pts.length<2)return '';
 const t0=Date.parse(series[0].time),t1=Date.parse(series.at(-1).time)||t0+1,max=Math.max(5,...pts.map(p=>p.depth_cm));
 const x=t=>((Date.parse(t)-t0)/(t1-t0||1)*200).toFixed(1),y=v=>(38-v/max*34).toFixed(1);
 return '<svg class="spark" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true"><path d="M'+pts.map(p=>x(p.time)+' '+y(p.depth_cm)).join('L')+'" fill="none" stroke="#FFB81C" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>';
}
function trend(c){if(c==null)return '<span class="muted">—</span>';if(c<=-2)return '<span class="melt">▼ '+n(Math.abs(c))+' cm</span>';if(c>=2)return '<span class="gain">▲ '+n(c)+' cm</span>';return '<span class="muted">stable</span>'}
function renderDepth(){
 const d=state.snow_depth,recs=(state.climate.records||[]).filter(r=>r.depth_cm!=null);
 const sp=recs.at(-1),prev=recs.at(-2);
 let rows='<div class="depth-row home"><div><b>Saint-Prosper</b><small>Climat Québec · 1 relevé par jour'+(sp?' · '+dateOnly(sp.date):'')+'</small></div><strong>'+(sp?n(sp.depth_cm)+' cm':'—')+'</strong><div>'+trend(sp&&prev?sp.depth_cm-prev.depth_cm:null)+'<small>sur 1 jour</small></div><div></div></div>';
 const st=(d?.stations||[]);
 rows+=st.map(s=>'<div class="depth-row"><div><b>'+esc(s.name)+'</b><small>'+s.km+' km · capteur horaire'+(s.latest?' · '+local(s.latest.time,{month:undefined,day:undefined}):'')+(s.temp!=null?' · '+n(s.temp)+' °C':'')+'</small></div><strong>'+(s.status!=='ok'?'<span class="muted">indisponible</span>':s.latest?n(s.latest.depth_cm)+' cm':'—')+'</strong><div>'+trend(s.change_24h)+'<small>sur 24 h</small></div><div>'+spark(s.series||[])+'</div></div>').join('');
 $('depth').innerHTML=rows;
 const ch=st.filter(s=>s.change_24h!=null),warm=st.some(s=>s.temp!=null&&s.temp>0);
 const melt=ch.some(s=>s.change_24h<=-2),gain=ch.some(s=>s.change_24h>=2),any=st.some(s=>s.latest?.depth_cm>0)||(sp?.depth_cm>0);
 const label=!any?'Pas de neige au sol':gain?'Accumulation en cours':melt?(warm?'Fonte en cours':'Tassement'):'Couvert stable';
 $('depth-state').textContent=label;$('depth-state').className='tag '+(melt&&warm?'amber':gain?'green':'');
 $('depth-note').textContent=(d?.note||'')+' La courbe montre les 72 dernières heures.';
}
function relTable(rows){
 if(!rows?.length)return '<p class="muted">Pas encore assez de jours comparés.</p>';
 const cm=v=>v==null?'—':n(v)+' cm',sg=v=>v==null?'—':(v>0?'+':'')+n(v)+' cm';
 return '<div class="table-scroll"><table class="rel"><thead><tr><th>Source</th><th>Écart par épisode</th><th>Biais</th><th>Écart précip.</th><th>Tempêtes 5 cm+ vues</th><th>Manquées</th><th>Fausses alertes</th><th>Épisodes</th></tr></thead><tbody>'+rows.map((r,i)=>'<tr'+(i===0?' class="best"':'')+'><td>'+(i===0?'★ ':'')+esc(r.nom)+'</td><td>'+cm(r.ecart_moyen_cm)+'</td><td>'+sg(r.biais_cm)+'</td><td>'+(r.ecart_precip_mm==null?'—':n(r.ecart_precip_mm)+' mm')+'</td><td>'+r.tempetes.detectees+'</td><td>'+r.tempetes.manquees+'</td><td>'+r.tempetes.fausses_alertes+'</td><td>'+(r.episodes??'—')+'</td></tr>').join('')+'</tbody></table></div>';
}
function renderReliability(){
 const s=state.scores;if(!s){$('reliability-method').textContent='Le tableau apparaîtra après le prochain passage du robot.';return}
 $('reliability-method').textContent=s.methode+' Biais : + = prévoit plus de neige que mesuré, − = moins.';
 const hist=s.historique||[],live=s.en_direct||[];
 const per=r=>r?.periode?' ('+dateOnly(r.periode[0])+' – '+dateOnly(r.periode[1])+')':'';
 $('reliability').innerHTML='<h3>Hiver dernier, prévision de la veille'+per(hist[0])+'</h3>'+relTable(hist)+'<p class="footnote">Seuls les modèles dont les prévisions passées sont archivées publiquement (européens et américain) peuvent être évalués sur l’hiver dernier.</p><h3>Cet hiver, toutes les sources suivies'+per(live[0])+'</h3>'+relTable(live)+'<p class="footnote">Se remplit chaque jour à partir des archives du robot : MétéoMédia, Weather Underground (jusqu’au 23 novembre), modèles canadiens, européen, américain, MET Norway et le consensus du plan.</p>';
 if(hist[0])$('reliability-tag').textContent='Meilleur hiver dernier : '+hist[0].nom;
 const c=state.confiance,names={};(state.models||[]).forEach(m=>names[m.id]=m.name);
 if(c&&Object.keys(c).length){
  const rows=Object.entries(c).sort((a,b)=>b[1].poids-a[1].poids);
  $('reliability').insertAdjacentHTML('afterbegin','<h3>Poids accordé à chaque source en ce moment</h3><div class="table-scroll"><table class="rel"><thead><tr><th>Source</th><th>Poids</th><th>Erreur retenue</th><th>Épisodes mesurés</th><th>État</th></tr></thead><tbody>'+rows.map(([k,v])=>'<tr><td>'+esc(names[k]||k)+'</td><td><span class="pbar"><i style="width:'+Math.round(v.poids*100)+'%"></i></span><b>'+n(v.poids)+'</b></td><td>'+n(v.erreur_cm)+' cm</td><td>'+v.episodes+(v.episodes?' <span class="muted">('+v.historique+' hiver dernier · '+v.cet_hiver+' cet hiver)</span>':'')+'</td><td><span class="tag '+(v.statut==='mesurée'?'green':v.statut==='en rodage'||v.statut==='à confirmer'?'amber':'')+'">'+esc(v.statut)+'</span>'+(v.statut!=='mesurée'?'<br><span class="muted">'+(v.base?'part de l’erreur de '+esc(names[v.base]||v.base)+' · ':'')+'vérifiée en direct : '+v.cet_hiver+' / '+(v.a_mesurer||5)+' épisodes</span>':'')+'</td></tr>').join('')+'</tbody></table></div><p class="footnote">Recalculé automatiquement à chaque passage du robot : chaque épisode de neige mesuré par Climat Québec est comparé à ce que chaque source prévoyait la veille. Plus l’erreur est petite, plus la source pèse dans le plan de sortie (médiane pondérée). Une source peu mesurée part d’une erreur par défaut de 7 cm et s’en détache à mesure que les épisodes s’accumulent; ceux de cet hiver comptent 1,5 fois plus. Un risque annoncé par les sites (verglas, pluie sur la neige…) n’envoie une alerte que s’il vient d’Environnement Canada, de 2 sources, ou d’une source mesurée de poids 0,6 et plus; sinon il est affiché « à confirmer ». Sources sans archive publique (modèles canadiens HRDPS et RDPS, MétéoMédia, MET Norway) : le robot garde chaque prévision depuis le 11 novembre 2026 et les compare à chaque épisode de neige mesuré; elles deviennent « mesurées » après 5 épisodes. MET Norway reprend surtout le modèle européen ECMWF IFS hors Scandinavie : il part de l’erreur mesurée d’IFS en attendant ses propres épisodes.</p>');
 }
}
const hhmm=v=>v?new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',hour:'numeric',minute:'2-digit'}).format(new Date(v)):'—';
const dayOf=v=>new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',weekday:'long',day:'numeric',month:'long'}).format(new Date(v));
function between(a,b){if(!a||hhmm(a)===hhmm(b))return '';if(!b)return ' (dès '+hhmm(a)+' selon le modèle le plus enneigé; jamais selon le moins enneigé)';return ' (entre '+hhmm(a)+' et '+hhmm(b)+' selon les modèles)'}
function renderPlan(){
 const models=state.models||[],ok=models.filter(m=>m.status==='ok');
 $('plan-models').textContent=ok.length+' / '+models.length+' modèles';$('plan-models').className='tag '+(ok.length>=2?'green':'amber');
 const wt=m=>m.confiance?' · poids '+n(m.confiance.poids):'',wtip=m=>m.confiance?'Confiance : poids '+n(m.confiance.poids)+', erreur retenue '+n(m.confiance.erreur_cm)+' cm par épisode, '+m.confiance.episodes+' épisodes mesurés ('+m.confiance.statut+(m.confiance.base?', part de l’erreur de '+m.confiance.base.toUpperCase():'')+'). ':'';
 $('model-list').innerHTML=models.slice().sort((a,b)=>(b.confiance?.poids||0)-(a.confiance?.poids||0)).map(m=>'<span class="tag '+(m.status!=='ok'?'amber':(m.confiance?.poids||0)>=0.6?'green':'')+'" title="'+esc(wtip(m)+(m.error||m.note||''))+'">'+esc(m.name)+(m.status==='ok'?wt(m):' · indisponible')+'</span>').join(' ');
 const plans=state.plan||[];
 if(!models.length)$('plan').innerHTML='<p class="muted">Le plan de sortie apparaîtra après la prochaine collecte du robot.</p>';
 else if(!plans.length)$('plan').innerHTML='<div class="plan-card calm"><strong>Aucune sortie prévue</strong><p class="muted">Les modèles ne prévoient pas d’épisode de neige approchant '+(state.plan_config?.seuil_cm||2)+' cm dans les 72 prochaines heures.</p></div>';
 else $('plan').innerHTML=plans.map(p=>{
  const go=p.statut!=='sous_seuil',tag=p.statut==='sortie'?'SORTIE PRÉVUE':p.statut==='possible'?'SORTIE POSSIBLE':'SOUS LE SEUIL';
  let html='<div class="plan-card '+(p.statut==='sortie'?'go':p.statut==='possible'?'maybe':'calm')+'"><div class="plan-top"><span class="tag '+(p.statut==='sortie'?'amber':'')+'">'+tag+'</span><span class="muted">'+(p.probabilite!=null?'Probabilité de sortie <b>'+p.probabilite+' %</b>'+(p.probabilite_detail?' ('+[['modeles','modèles'],['ensemble','ensemble européen'],['nbm','NBM']].filter(([k])=>p.probabilite_detail[k]!=null).map(([k,l])=>l+' '+p.probabilite_detail[k]+' %').join(' · ')+')':'')+' · ':'')+'Confiance '+esc(p.confiance.toLowerCase())+' · '+p.modeles+' modèle'+(p.modeles>1?'s':'')+'</span></div>';
  if(go){html+='<h3>'+esc(dayOf(p.depart))+'</h3><div class="plan-times"><div><label>Départ</label><strong>'+hhmm(p.depart)+'</strong></div>'+(p.echeance?'<div><label>Propre pour</label><strong>'+hhmm(p.echeance)+'</strong></div>':'<div><label>Fin de tournée</label><strong>≈ '+hhmm(p.fin_tournee)+'</strong></div>')+'<div><label>Fin de la tempête</label><strong>≈ '+hhmm(p.fin)+'</strong></div>'+(p.final?'<div><label>'+finalLbl(p.final)+'</label><strong>'+hhmm(p.final.heure)+'</strong></div>':'')+'</div>';
   html+='<ul class="plan-facts"><li>'+n(p.plan_config_seuil||state.plan_config?.seuil_cm||2)+' cm atteints vers <b>'+hhmm(p.seuil_atteint||p.seuil_fourchette[0])+'</b>'+esc(between(p.seuil_fourchette[0],p.seuil_fourchette[1]))+'</li><li>Neige de l’épisode : <b>≈ '+n(planCm(p))+' cm</b> · '+esc(planLbl(p))+' (probable entre '+n(p.fourchette_cm[0])+' et '+n(p.fourchette_cm[1])+' cm; somme heure par heure, comme l’aperçu et le résumé 72 h)</li>'+(p.ensemble?'<li>Ensemble européen (51 versions du modèle) : <b>'+(p.ensemble.prob_2cm??p.ensemble.prob_5cm)+' %</b> de chances de '+(p.ensemble.prob_2cm!=null?2:5)+' cm ou plus ce jour-là · médiane '+n(p.ensemble.p50_cm)+' cm, de '+n(p.ensemble.p10_cm)+' à '+n(p.ensemble.p90_cm)+' cm (10–90 %)'+heightOdds(p.ensemble)+'</li>':'')+(p.fiables?.length?'<li>Selon les modèles, du plus fiable au moins fiable : '+p.fiables.map(r=>esc(r.nom.split(' (')[0].split(' ·')[0])+' <b>'+n(r.cm)+' cm</b>'+(r.statut==='mesurée'?'':' <span class="muted">('+esc(r.statut)+')</span>')).join(' · ')+'</li>':'')+'<li>Tournée de <b>'+n(p.duree_h)+' h</b> par machine'+(p.neige_a_echeance_cm!=null?' pour ≈ '+n(p.neige_a_echeance_cm)+' cm tombés à l’échéance':'')+'</li>'+(p.final?'<li>'+(p.final.type==='reprise_matin'?'Passage rapide en fin de journée, puis reprise le lendemain matin (propre pour '+hhmm(p.final.echeance)+')':p.final.type==='deuxieme_tournee'?'2e tournée complète':'Nettoyage final')+' : ≈ '+n(p.final.neige_cm)+' cm tombés après '+(p.final.type==='reprise_matin'?'le passage du soir':'le départ')+(p.final.duree_h?' · '+n(p.final.duree_h)+' h':'')+'</li>':'<li>Pas de nettoyage final prévu : la neige cesse avant ou peu après le départ.</li>')+'</ul>';}
  else html+='<p>'+esc(p.resume)+'</p>';
  if(p.notes?.length)html+='<ul class="plan-notes">'+p.notes.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>';
  return html+'</div>'}).join('');
 const hours=series().filter(r=>r.sn!=null&&r.t+HR>Date.now()).slice(0,48).map(r=>({time:new Date(r.t).toISOString(),snow_cm:r.sn,lo:r.lo??r.sn,hi:r.hi??r.sn,n:r.n}));
 if(!hours.length){$('timeline').innerHTML='<p class="muted">Aucune série horaire disponible.</p>';return}
 const max=Math.max(1,...hours.map(h=>h.hi)),marks={};
 for(const p of plans){if(p.depart)marks[new Date(p.depart).setMinutes(0,0,0)]='Départ';if(p.final)marks[new Date(p.final.heure).setMinutes(0,0,0)]=finalLbl(p.final)}
 $('timeline').innerHTML=hours.map((h,i)=>{const t=Date.parse(h.time),hr=+new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',hour:'numeric',hourCycle:'h23'}).formatToParts(new Date(t)).find(x=>x.type==='hour').value,mark=marks[t];
  return '<div class="tl-col'+(hr===0?' midnight':'')+(mark?' mark':'')+'" title="'+esc(hhmm(h.time)+' · '+n(h.snow_cm)+' cm/h (de '+n(h.lo)+' à '+n(h.hi)+') · '+h.n+' modèles')+'"><div class="tl-bar"><span class="tl-range" style="bottom:'+(h.lo/max*100)+'%;height:'+Math.max(0,(h.hi-h.lo)/max*100)+'%"></span><span class="tl-med" style="height:'+(h.snow_cm/max*100)+'%"></span></div>'+(mark?'<em>'+esc(mark)+'</em>':'')+'<small>'+(hr===0?esc(new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',weekday:'short'}).format(new Date(t))):hr%3===0?hr+'h':'')+'</small></div>'}).join('');
 const detail=$('precip-detail');if(detail)detail.innerHTML=precipRows(hourlyPrecip().slice(0,72));
}
function renderNbm(){
 const p=state.nbm_proba,tr=(p?.tranches||[]).filter(t=>Date.parse(t.fin)>Date.now());
 $('nbm-panel').hidden=!tr.length;if(!tr.length)return;
 const best=Math.max(0,...tr.map(t=>t.p_2_5cm??0));
 $('nbm-tag').textContent=best>=50?'2,5 cm+ probable':best>=20?'2,5 cm+ possible':'NOAA NBM';$('nbm-tag').className='tag '+(best>=50?'amber':best>=20?'':'green');
 if(!tr.some(t=>(t.p_2_5cm||0)>0||(t.snow_cm||0)>=0.5)){$('nbm').innerHTML='<p class="muted">Aucune chance de neige d’ici '+esc(dayOf(tr.at(-1).fin))+' selon la synthèse américaine : 0 % de 2,5 cm et plus sur chaque tranche de 6 h.</p>';return}
 const bar=v=>v==null?'<span class="muted">—</span>':'<span class="pbar"><i style="width:'+Math.max(0,Math.min(100,v))+'%"></i></span><b class="'+(v>=50?'hi':'')+'">'+v+' %</b>';
 $('nbm').innerHTML='<div class="table-scroll"><table class="nbm"><thead><tr><th>Tranche</th><th>Neige</th><th>2,5 cm et +</th><th>5 cm et +</th><th>Temp.</th></tr></thead><tbody>'+tr.map(t=>'<tr><td>'+esc(new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',weekday:'short',day:'numeric'}).format(new Date(t.debut)))+' · '+hhmm(t.debut)+'–'+hhmm(t.fin)+'</td><td>'+(t.snow_cm==null?'—':n(t.snow_cm)+' cm')+'</td><td>'+bar(t.p_2_5cm)+'</td><td>'+bar(t.p_5cm)+'</td><td>'+n(t.temp)+'°</td></tr>').join('')+'</tbody></table></div>';
}
const GRAV=[['Dégagée','green'],['À surveiller',''],['Enneigée','amber'],['Glacée','red']];
function renderRoutes(){
 const r=state.routes,segs=r?.segments||[];
 $('routes-panel').hidden=!r||r.status==='unavailable'&&!segs.length;if($('routes-panel').hidden)return;
 const g=r.resume?.gravite??0;$('routes-tag').textContent=r.resume?GRAV[g][0]+' · '+(segs[0]?.route||''):'—';$('routes-tag').className='tag '+GRAV[g][1];
 const since=v=>v?local(String(v).replace(/\//g,'-').replace(' ','T')+(/[Z+]/.test(v)?'':'-05:00')):'—';
 $('routes-rows').innerHTML=segs.slice(0,8).map(s=>'<tr><td><b>'+esc(s.route)+'</b><small>'+n(s.km)+' km</small></td><td>'+esc(s.de||'')+' → '+esc(s.a||'')+'</td><td><span class="tag '+GRAV[s.gravite||0][1]+'">'+esc(s.chaussee||'—')+'</span>'+(s.lames_neige?' <span class="tag amber">Lames de neige</span>':'')+'</td><td>'+esc(s.visibilite||'—')+'</td><td>'+esc(since(s.depuis))+'</td></tr>').join('')||'<tr><td colspan="5" class="muted">Aucun tronçon publié dans le secteur.</td></tr>';
 const ev=r.evenements||[];
 $('routes-events').innerHTML=ev.length?'<ul class="route-events">'+ev.slice(0,6).map(e=>'<li><span class="tag amber">'+esc(e.entrave||'Avertissement')+'</span> '+esc([e.route&&('Route '+e.route),e.lieu,e.municipalite,e.direction&&('direction '+e.direction.toLowerCase())].filter(Boolean).join(' · '))+(e.cause?' <span class="muted">('+esc(e.cause)+')</span>':'')+'</li>').join('')+'</ul>':'';
 const cams=r.cameras||[];
 $('cameras').innerHTML=cams.map(c=>'<figure class="cam" data-video="'+esc(c.video)+'"><button class="cam-play" aria-label="Voir la caméra '+esc(c.nom)+'">▶ Voir</button><figcaption>'+esc(c.nom)+'<small>'+n(c.km)+' km'+(c.page?' · <a href="'+esc(c.page)+'" target="_blank" rel="noopener">Québec 511 ↗</a>':'')+'</small></figcaption></figure>').join('')||'<p class="muted">Aucune caméra dans le secteur.</p>';
 document.querySelectorAll('.cam-play').forEach(b=>b.onclick=()=>{const f=b.closest('.cam');b.outerHTML='<video src="'+esc(f.dataset.video)+'" autoplay muted loop playsinline controls></video>'});
 $('routes-note').textContent='État des routes noté par les patrouilleurs du ministère des Transports (Québec 511, données ouvertes), lu à '+hhmm(r.fetched_at)+'. « Lames de neige » : bandes de neige soufflée sur la chaussée. Les vidéos sont chargées en direct depuis Québec 511.';
}
// Avertissement d'avalanche (endroits près des Chic-Chocs) et bulletin d'Avalanche Québec.
const AV_URL='https://avalanchequebec.ca/bulletin-davalanche/';
function avalancheHtml(s,tag='small'){if(!s.avalanche_note&&!s.bulletin_avalanche)return '';const b=s.bulletin_avalanche;
 const lvl=b?.max,txt=b?(lvl?'Bulletin '+esc(b.titre)+' : danger jusqu’à '+lvl+'/5'+(b.jours?.[0]?' ('+esc(b.jours[0].jour||'')+' : alpin '+esc(b.jours[0].alpin||'—')+', sous la limite des arbres '+esc(b.jours[0].sous||'—')+')':''):'Bulletin '+esc(b.titre)+' : pas encore de prévision cette saison'):'';
 return '<'+tag+' class="aval'+(lvl>=3?' high':'')+'">⚠ '+esc(s.avalanche_note||'')+(txt?' '+txt+'.':'')+' <a href="'+AV_URL+'" target="_blank" rel="noopener">Avalanche Québec ↗</a></'+tag+'>'}
const SURF_C={'Poudreuse':'green','Neige fraîche':'green','Bonne base':'green','Ventée / tapée':'amber','Base mince':'amber','Lourde (redoux)':'amber','Croûte / glacée':'red','Pas de neige':''};
const motoSeason=()=>{const md=mmdd(new Date());return md>=1115||md<=430}; // motoneige : 15 novembre au 30 avril seulement
let motoMap=null,motoMarkers=null;
function initMotoMap(){
 const M=state?.motoneige;if(!M||typeof L==='undefined')return;
 const spots=M.endroits||[],noteOf=s=>Math.max(0,...(s.fin_de_semaine||[]).map(d=>d.note));
 if(!motoMap){
  motoMap=L.map('moto-map',{scrollWheelZoom:false}).setView([46.6,-70.6],7);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',{maxZoom:14,attribution:'Fond © Esri'}).addTo(motoMap);
  // Terres publiques (PATP) : le service WMS ne dessine pas les zones; on passe par l'export ArcGIS, tuile par tuile.
  const Export=L.TileLayer.extend({getTileUrl(c){const s=this.getTileSize(),nw=L.CRS.EPSG3857.project(this._map.unproject([c.x*s.x,c.y*s.y],c.z)),se=L.CRS.EPSG3857.project(this._map.unproject([(c.x+1)*s.x,(c.y+1)*s.y],c.z));
   return 'https://servicescarto.mrnf.gouv.qc.ca/pes/rest/services/Territoire/PATP_prov_WMS/MapServer/export?'+new URLSearchParams({bbox:[nw.x,se.y,se.x,nw.y].join(','),bboxSR:3857,imageSR:3857,size:s.x+','+s.y,layers:'show:1',format:'png32',transparent:'true',f:'image'})}});
  new Export('',{opacity:.42,attribution:'Terres publiques © MRNF Québec'}).addTo(motoMap);
  L.tileLayer.wms('https://geo.environnement.gouv.qc.ca/donnees/services/Biodiversite/Aires_protegees/MapServer/WMSServer',{layers:'AP_-_Parcs_nationaux_du_Québec_-_MELCCFP_Parcs5969',format:'image/png',transparent:true,version:'1.3.0',opacity:.6,attribution:'Parcs nationaux © MELCCFP'}).addTo(motoMap);
  fetch('terres-maine.geojson').then(r=>r.ok?r.json():null).then(g=>{if(g)L.geoJSON(g,{style:{color:'#5FCB8E',weight:1,fillColor:'#5FCB8E',fillOpacity:.35},onEachFeature:(f,l)=>l.bindPopup('<b>'+esc(f.properties.nom)+'</b><br>Terre publique de l’État du Maine · '+f.properties.ha+' ha')}).addTo(motoMap)}).catch(()=>{});
  L.circleMarker([46.214,-70.486],{radius:6,color:'#fff',weight:2,fillColor:'#FFB81C',fillOpacity:1}).addTo(motoMap).bindPopup('Saint-Prosper (départ)');
 }
 if(motoMarkers)motoMap.removeLayer(motoMarkers);
 const col=n=>n>=6?'#5FCB8E':n>=4?'#FFB81C':'#8394B0',drive=m=>Math.floor(m/60)+' h '+String(m%60).padStart(2,'0');
 motoMarkers=L.layerGroup(spots.map(s=>L.circleMarker([s.lat,s.lon],{radius:9,color:'#0B1322',weight:2,fillColor:col(noteOf(s)),fillOpacity:1}).bindPopup('<b>'+esc(s.nom)+'</b><br>'+esc(s.terre||'')+'<br>Route : '+drive(s.route_min)+' · '+s.km+' km<br>Fin de semaine : '+noteOf(s)+'/10'+(s.note?'<br><small>'+esc(s.note)+'</small>':'')+(s.avalanche_note?'<br>'+avalancheHtml(s):'')+('<br><a href="carte.html#'+encodeURIComponent(s.id)+'">🗺 Carte plein écran du secteur ↗</a>'+(s.lien?'<br><a href="'+esc(s.lien)+'" target="_blank" rel="noopener">Carte ITS : accès, stationnements ↗</a>':''))))).addTo(motoMap);
 motoMap.fitBounds(L.latLngBounds(spots.map(s=>[s.lat,s.lon]).concat([[46.214,-70.486]])),{padding:[24,24]});
 setTimeout(()=>motoMap.invalidateSize(),60);
}
function renderMoto(){
 const M=state.motoneige,on=!!M&&motoSeason();$('tab-motoneige').hidden=!on;if(!on){if(!$('motoneige').hidden)tab('operations');return}
 const spots=M.endroits||[],byId=Object.fromEntries(spots.map(s=>[s.id,s])),drive=m=>Math.floor(m/60)+' h '+String(m%60).padStart(2,'0');
 const we=spots[0]?.fin_de_semaine||[];if(we[0])$('moto-sat').textContent=dayLabel(we[0].date).replace(/ \S+\.?$/,'');if(we[1])$('moto-sun').textContent=dayLabel(we[1].date).replace(/ \S+\.?$/,'');
 const cell=d=>d?'<b class="moto-note n'+Math.min(10,Math.round(d.note))+'">'+d.note+'/10</b> <span class="tag '+(SURF_C[d.surface]??'')+'">'+esc(d.surface)+'</span><small>base ≈ '+d.base_cm+' cm'+(d.fraiche_48h_cm>=1?' · +'+n(d.fraiche_48h_cm)+' cm en 48 h':'')+(d.pluie_mm>=0.5?' · pluie '+n(d.pluie_mm)+' mm':'')+'</small>':'—';
 const ranked=(M.classement||[]).map(k=>byId[k]).filter(Boolean),best=ranked[0],top=s=>s?Math.max(0,...s.fin_de_semaine.map(d=>d.note)):0,bestNote=top(best);
 const ok=bestNote>=4;
 $('moto-status').className='signal '+(ok?'watch':'calm');
 $('moto-status').innerHTML='<div><span class="tag '+(ok?'green':'')+'">FIN DE SEMAINE</span><h2>'+(ok?esc(best.nom)+' : '+bestNote+'/10, '+drive(best.route_min)+' de route':'Pas encore de conditions de hors-piste.')+'</h2><p>'+(ok?'Meilleur rapport conditions / route. '+(top(ranked[1])>=4?'Ensuite : '+esc(ranked[1].nom)+'.':''):'Aucun endroit n’a assez de base prévue pour le hors-piste ('+(state.motoneige?.base?.min_cm||50)+' cm et plus) pour la fin de semaine.')+'</p></div>';
 $('moto-tag').textContent=M.status==='stale'||Date.now()-Date.parse(M.mis_a_jour)>8*3600000?'Données anciennes':'NBM · HRDPS · HRRR · '+local(M.mis_a_jour);$('moto-tag').className='tag '+(M.status==='stale'||Date.now()-Date.parse(M.mis_a_jour)>8*3600000?'amber':'');
 const order=ranked.length?ranked:spots;
 $('moto-rows').innerHTML=order.map(s=>{const sat=s.fin_de_semaine[0],sun=s.fin_de_semaine[1],sol=s.neige_sol?.cm,v=s.variation_72h_cm;
  return '<tr><td><b>'+esc(s.nom)+'</b>'+(s.terre?'<small>'+esc(s.terre)+'</small>':'')+(s.note?'<small>'+esc(s.note)+'</small>':'')+avalancheHtml(s)+('<small><a href="carte.html#'+encodeURIComponent(s.id)+'">🗺 Carte du secteur (ma position, stationnements) ↗</a></small>'+(s.lien?'<small><a href="'+esc(s.lien)+'" target="_blank" rel="noopener">Carte ITS : accès, stationnements ↗</a></small>':''))+'</td><td>'+drive(s.route_min)+'<small>'+s.km+' km</small></td><td>'+(sol==null?'—':n(sol)+' cm')+(v!=null?'<small class="'+(v>=2?'gain':v<=-2?'melt':'')+'">'+(v>0?'+':'')+n(v)+' cm en 72 h</small>':'')+'</td><td>'+cell(sat)+'</td><td>'+cell(sun)+'</td><td><b>'+(s.vaut_la_route==null?'—':n(s.vaut_la_route))+'</b></td></tr>'}).join('');
 $('moto-details').innerHTML=order.map(s=>'<details class="moto-days"><summary>'+esc(s.nom)+' · 7 jours</summary><div class="table-scroll"><table class="moto"><tbody>'+s.jours.map(d=>'<tr><td>'+esc(dayLabel(d.date).replace(/ \S+\.?$/,''))+'</td><td>'+cell(d)+'</td><td>'+n(d.tmax)+'°'+(d.rafales_kmh>=40?'<small>💨 '+d.rafales_kmh+' km/h</small>':'')+'</td></tr>').join('')+'</tbody></table></div></details>').join('');
 $('moto-note').textContent='Note de 0 à 10 : base de neige pour le hors-piste (0 à 5 points : 50, 70, 90, 110, 140 cm) + surface (poudreuse +4, neige fraîche +2, bonne base +1, ventée 0, lourde −1, croûte −2) − pluie. Moins de 50 cm de base : 2/10 au plus (roches, souches et chablis en forêt). « Vaut la route » : la meilleure note de la fin de semaine moins 1 point par heure de route au-delà de la première. Croûte : dégel ou pluie dans les 72 h puis regel, sans 5 cm de neige fraîche par-dessus. '+(M.note||'')+' Temps de route : vitesses d’été, depuis Saint-Prosper.';
}
function renderTransport(){
 const r=state.routes||{},g=r.degel,tw=r.travaux||[];
 $('transport-panel').hidden=!g&&!tw.length;if($('transport-panel').hidden)return;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto'}).format(new Date());
 if(g?.debut&&g?.fin){
  const on=today>=g.debut&&today<=g.fin,soon=today<g.debut,dd=v=>dateOnly(v);
  $('degel-tag').textContent=on?'Dégel en cours':soon?'Dégel à venir':'Hors période de dégel';$('degel-tag').className='tag '+(on?'red':soon?'amber':'green');
  $('degel').innerHTML=(on?'<b>Charges réduites pour les camions</b> jusqu’au '+esc(dd(g.fin)):soon?'Prochaine période de dégel : du <b>'+esc(dd(g.debut))+'</b> au <b>'+esc(dd(g.fin))+'</b>':'Dernière période de dégel : du '+esc(dd(g.debut))+' au '+esc(dd(g.fin))+'. Le MTQ publie la prochaine au début de mars')+' ('+esc(g.zone||'')+(g.partie?', '+esc(g.partie):'')+'). <a href="'+esc(g.source)+'" target="_blank" rel="noopener">Détails MTQ ↗</a>';
 }else{$('degel-tag').textContent='Dégel';$('degel').textContent='Période de dégel non publiée.'}
 const per=t=>t.debut?esc(dateOnly(t.debut.slice(0,10)))+' → '+esc(dateOnly(t.fin.slice(0,10))):'—';
 $('travaux-rows').innerHTML=tw.map(t=>'<tr><td><b>'+esc(t.travaux||'Travaux')+'</b><small>'+(t.route?'Route '+esc(t.route)+' · ':'')+n(t.km)+' km</small></td><td>'+esc(t.lieu||'')+'</td><td>'+(t.charge?'<span class="tag amber">'+esc(t.charge)+'</span> ':'')+esc(t.entrave||'')+'</td><td>'+per(t)+'</td></tr>').join('')||'<tr><td colspan="4" class="muted">Aucun chantier routier publié dans le secteur.</td></tr>';
}
// Aperçu rapide (haut de l'onglet Déneigement) : conditions actuelles, plan, radar, neige heure par heure, routes, 5 jours.
// Prévisions jour (6 h-18 h) et nuit (18 h-6 h) : médianes des modèles pondérées par leur fiabilité mesurée
// (neige : confiance, pluie : confiance_pluie); probabilité : MétéoMédia et Environnement Canada par période.
function halves(){const tz=TZQ,key=t=>new Intl.DateTimeFormat('en-CA',{timeZone:tz}).format(t),hr=t=>+new Intl.DateTimeFormat('en-CA',{timeZone:tz,hour:'numeric',hourCycle:'h23'}).format(t);
 // Jour = 6 h-18 h, nuit = 18 h-6 h (la nuit porte la date de son soir). Neige et pluie : somme de la série canonique (3 h couvertes au moins);
 // le bloc en cours ne compte que les heures à venir. Températures : médiane des modèles.
 const slot=t=>{const u=t-6*HR;return key(u)+'|'+(hr(u)<12?'jour':'nuit')},acc={},now=Date.now();
 const wmed=a=>{a=a.filter(p=>p[0]!=null&&p[1]>0).sort((x,y)=>x[0]-y[0]);const tot=a.reduce((t,p)=>t+p[1],0);let c=0;for(const [v,w] of a){c+=w;if(c>=tot/2-1e-9)return v}return null};
 const mk=()=>({hi:[],lo:[],sn:[],rn:[],pop:[],txt:[]});
 for(const m of state.models||[]){if(m.status!=='ok')continue;const per={};
  for(const h of m.hours||[]){const t=Date.parse(h.time);if(t<now-HR)continue;const k=slot(t),e=per[k]=per[k]||{hi:-99,lo:99,n:0};
   if(h.temp!=null){e.hi=Math.max(e.hi,h.temp);e.lo=Math.min(e.lo,h.temp)}e.n++}
  for(const k in per){const e=per[k];if(e.n<3)continue;const x=acc[k]=acc[k]||mk();
   if(e.hi>-99){x.hi.push([e.hi,1]);x.lo.push([e.lo,1])}}}
 const ser={};for(const r of series()){if(r.t<now-HR)continue;const k=slot(r.t),e=ser[k]=ser[k]||{sn:0,rn:0,hs:0,hr:0};acc[k]=acc[k]||mk();
  if(r.sn!=null){e.sn+=r.sn;e.hs++}if(r.rn!=null){e.rn+=r.rn;e.hr++}}
 const pct=v=>v==null?null:parseFloat(String(v));
 for(const s of state.sources||[])for(const p of s.periods||[]){const v=pct(p.pop);let k;
  if(p.start_h!=null){const t=Date.parse(p.date+'T'+String(p.start_h).padStart(2,'0')+':00:00-05:00');k=slot(t+3600e3)}
  else k=p.date+'|'+(/soir|nuit/i.test(p.label)?'nuit':'jour');
  const x=acc[k]=acc[k]||mk();if(v!=null&&!isNaN(v))x.pop.push(v);if(p.text)x.txt[s.id==='eccc'?'unshift':'push'](p.text)}
 // Probabilité précise (au pour cent) : NBM sur 12 h, 7 h-19 h et 19 h-7 h; sinon MétéoMédia / Environnement Canada (par 10 %).
 const nbmPop={};for(const w of state.pop12?.fenetres||[])nbmPop[slot(Date.parse(w.debut)+3600e3)]=w.pop;
 const out={};for(const k in acc){const x=acc[k],e=ser[k];out[k]={hi:wmed(x.hi),lo:wmed(x.lo),sn:e&&e.hs>=3?e.sn:null,rn:e&&e.hr>=3?e.rn:null,pop:nbmPop[k]??(x.pop.length?Math.round(Math.max(...x.pop)):null),txt:x.txt[0]||''}}
 return out}
const MOON='<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M30 8a16 16 0 1 0 12 26A14 14 0 0 1 30 8z" fill="#FFD166"/></svg>';
const finalLbl=f=>f.type==='reprise_matin'?'Reprise le matin':f.type==='deuxieme_tournee'?'2e tournée':'Nettoyage final';
// Conditions actuelles (coin du haut) : lues directement chez Environnement Canada par le téléphone,
// toutes les 15 min (observation horaire de Beauceville), sans attendre le robot; sinon, données du robot.
const ECCC_NOW='https://api.weather.gc.ca/collections/citypageweather-realtime/items/qc-b6?f=json';
const nowVal=x=>{const r=x?.value?.fr??x?.value?.en??x?.value??(typeof x==='number'?x:null);return Number.isFinite(+r)&&r!==null&&r!==''?+r:null};
const nowTxt=x=>typeof x==='string'?x:x?.fr||x?.en||'';
// Affiche la température actuelle : jamais un « — » nu si une valeur existe (observation, sinon station du robot, sinon prévision).
function showNow({temp,cond,chill,wind,note}){
 nowWx={temp,cond:cond||''};
 $('now-temp').textContent=temp==null?'—':(Math.round(temp)+0)+' °C';$('now-cond').textContent=cond||'—';
 $('now-extra').textContent=[chill!=null&&temp!=null&&chill<temp-1?'ressenti '+Math.round(chill)+' °C':'',wind!=null?'vent '+Math.round(wind)+' km/h':'',note||''].filter(Boolean).join(' · ');
 $('now-icon').innerHTML=cond?symbol([riskOf(cond)]):'';
}
function paintNow(cur,h0,obs){
 const temp=nowVal(cur.temperature);
 showNow({temp,cond:nowTxt(cur.condition)||nowTxt(h0?.condition),chill:nowVal(cur.windChill),wind:nowVal(cur.wind?.speed),note:obs?'observé '+hhmm(obs):''});
}
// Repli quand l'observation directe échoue : 1) conditions ECCC du robot, 2) dernière observation d'une station (SWOB),
// 3) première heure de la prévision (étiquetée « prévu »).
function paintFallback(){
 const e=(state?.sources||[]).find(s=>s.id==='eccc'&&s.status==='ok'),hs=e?.hourly||[],now=Date.now();
 const h0=hs.find(h=>Date.parse(h.time)<=now&&Date.parse(h.time)+3600e3>now)||hs.find(h=>Date.parse(h.time)>now)||hs[0];
 const cur=e?.current||{},cc=nowTxt(cur.condition)||nowTxt(h0?.condition);
 if(nowVal(cur.temperature)!=null){const ts=nowTxt(cur.timestamp)||e.fetched_at;return showNow({temp:nowVal(cur.temperature),cond:cc,chill:nowVal(cur.windChill),wind:nowVal(cur.wind?.speed),note:'observé '+hhmm(ts)})}
 const obs=(state?.snow_depth?.stations||[]).map(st=>({st,l:st.latest||(st.series||[]).filter(x=>x.temp!=null).at(-1)})).filter(({l})=>l&&Number.isFinite(l.temp)&&Date.parse(l.time)<=now+36e5&&now-Date.parse(l.time)<=8*36e5)
  .sort((a,b)=>Date.parse(b.l.time)-Date.parse(a.l.time)||(a.st.km??1e9)-(b.st.km??1e9))[0];
 if(obs)return showNow({temp:obs.l.temp,cond:cc,note:'observé '+hhmm(obs.l.time)+' · '+obs.st.name});
 let t=Number.isFinite(h0?.temp)?h0.temp:null;
 if(t==null){try{t=hourlyPrecip().find(h=>h.temp!=null)?.temp??null}catch(_){}}
 showNow({temp:t,cond:cc,note:t!=null?'prévu':''});
}
async function liveNow(){
 try{const r=await fetch(ECCC_NOW,{cache:'no-store'});if(!r.ok)throw 0;const p=(await r.json()).properties||{},cur=p.currentConditions||{};
  const now=Date.now(),hs=p.hourlyForecastGroup?.hourlyForecasts||[],h0=hs.find(h=>Date.parse(h.timestamp)+3600e3>now)||hs[0];
  const obs=cur.timestamp?.fr||cur.timestamp?.en||cur.timestamp;
  if(nowVal(cur.temperature)==null)throw 0;liveNow.ok=true;paintNow(cur,h0,obs);try{initMini()}catch(_){}
 }catch(_){/* hors ligne : on garde les données du robot */if(state&&!liveNow.ok)try{paintFallback()}catch(_){}}
}
liveNow();setInterval(liveNow,15*60e3);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')liveNow()});

function hourlyPrecip(){
 const by=new Map();
 for(const m of state.models||[]){if(m.status!=='ok')continue;
  for(const h of m.hours||[]){const t=Date.parse(h.time);if(!Number.isFinite(t))continue;
   const a=by.get(t)||{rain:[],snow:[],temp:[],ice:false,mixed:false,unknown:false};by.set(t,a);
   const p=h.precip_mm,s=h.snow_cm,temp=h.temp;
   if(Number.isFinite(s))a.snow.push(s);
   if(Number.isFinite(temp))a.temp.push(temp);
   if(h.verglas===true)a.ice=true;
   if(Number.isFinite(p)&&p>=0){
    if(p===0)a.rain.push(0);
    else if(h.verglas===true){a.unknown=true}
    else if(Number.isFinite(s)&&s===0&&Number.isFinite(temp)&&temp>0.5)a.rain.push(p);
    else if(Number.isFinite(s)&&s>0&&Number.isFinite(temp)&&temp<=0.5)a.rain.push(0);
    else if(Number.isFinite(temp)&&temp>0.5&&temp<2){a.mixed=true;a.unknown=true}
    else a.unknown=true;
   }
  }
 }
 const median=v=>{if(!v.length)return null;v.sort((a,b)=>a-b);const i=Math.floor(v.length/2);return v.length%2?v[i]:(v[i-1]+v[i])/2};
 const ser=new Map(series().map(r=>[r.t,r]));
 const ec=new Map(((state.sources||[]).find(x=>x.id==='eccc')?.hourly||[]).map(h=>[Math.floor(Date.parse(h.time)/3600e3),h]));
 return [...by].sort((a,b)=>a[0]-b[0]).filter(([t])=>t+3600000>Date.now()).map(([t,a])=>{
  const e=ec.get(Math.floor(t/3600e3));
  const sr=ser.get(t),sn=sr?.sn??null,rn=sr?.rn??null,wet=rn!=null&&rn>=0.05,white=sn!=null&&sn>=0.05;
  return {time:new Date(t).toISOString(),snow:sn,rain:rn,temp:Number.isFinite(e?.temp)?e.temp:median(a.temp),pop:Number.isFinite(e?.pop)?e.pop:null,wind:Number.isFinite(e?.wind)?e.wind:null,gust:Number.isFinite(e?.gust)?e.gust:null,type:a.ice?'Verglas possible':a.mixed||(wet&&white)?'Pluie / neige possible':white?'Neige':wet?'Pluie':a.unknown||rn==null||sn==null?'Indéterminé':'Aucune précipitation'};
 });
}
const heightOdds=ens=>{const l=[[2,'prob_2cm'],[5,'prob_5cm'],[10,'prob_10cm'],[15,'prob_15cm'],[25,'prob_25cm']].filter(([,k])=>Number.isFinite(ens?.[k]));
 return l.length?'<div class="odds"><span class="muted">Chances d’atteindre (ensemble européen)</span><div class="odds-row">'+l.map(([c,k])=>'<span class="odd"><b>'+c+' cm+</b> '+ens[k]+' %</span>').join('')+'</div></div>':''};
const epandOn=()=>(state?.epandage||[]).filter(it=>(it.probabilite??100)>=EPAND_MIN);
const FLAG_EP='<span class="flag-ep" title="Épandage à prévoir">🧂</span>';
const dayShort=v=>new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',weekday:'short',day:'numeric'}).format(new Date(v));
function precipRows(hours){
 const eh=new Set(EQ?[]:epandOn().filter(it=>it.depart).map(it=>Math.floor(Date.parse(it.depart)/3600e3)));
 const isDry=h=>h.type==='Aucune précipitation'&&!eh.has(Math.floor(Date.parse(h.time)/3600e3));
 const one=h=>{const fl=eh.has(Math.floor(Date.parse(h.time)/3600e3));
  return '<div class="precip-hour"><b>'+esc(dayShort(h.time))+' '+hhmm(h.time)+'</b><span class="ph-type">'+esc(h.type)+(fl?' '+FLAG_EP:'')+'</span><span class="ph-t">'+(h.temp==null?'—':n(Math.round(h.temp))+' °C')+'</span><span class="ph-p">💧 '+(h.pop==null?'—':n(h.pop)+' %')+'</span><span class="ph-s">❄ '+(h.snow==null?'—':n(h.snow)+' cm')+'</span><span class="ph-r">'+(h.rain==null?'—':n(h.rain)+' mm')+'</span>'+(h.wind!=null?'<span class="ph-w">💨 '+n(h.wind)+(h.gust!=null?'/'+n(h.gust):'')+' km/h</span>':'')+'</div>'};
 // Séries de 3 heures sèches consécutives et plus : une seule ligne compacte (heures, « sec », min à max).
 const out=[];
 for(let i=0;i<hours.length;){
  let j=i;
  if(isDry(hours[i])){while(j+1<hours.length&&isDry(hours[j+1])&&Date.parse(hours[j+1].time)-Date.parse(hours[j].time)===36e5)j++}
  if(j-i+1>=3){const run=hours.slice(i,j+1),ts=run.map(h=>h.temp).filter(x=>x!=null).map(x=>Math.round(x)+0),a=run[0],z=run[run.length-1];
   const t=ts.length?Math.min(...ts)===Math.max(...ts)?n(Math.min(...ts))+' °C':n(Math.min(...ts))+' à '+n(Math.max(...ts))+' °C':'';
   out.push('<div class="precip-hour dry-run"><b>'+esc(dayShort(a.time))+' '+hhmm(a.time).replace(/ 00$/,'')+' → '+(dayShort(a.time)===dayShort(z.time)?'':esc(dayShort(z.time))+' ')+hhmm(z.time).replace(/ 00$/,'')+'</b><span class="ph-type">sec · '+run.length+' h</span>'+(t?'<span class="ph-t">'+t+'</span>':'')+'</div>');i=j+1}
  else{out.push(one(hours[i]));i++}
 }
 return '<div class="precip-hours">'+out.join('')+'</div>';
}

function renderQuick(){
 const e=state.sources.find(s=>s.id==='eccc'&&s.status==='ok');
 if(!liveNow.ok)paintFallback();
 // Plan de sortie
 const p=(state.plan||[]).find(x=>x.statut==='sortie'||x.statut==='possible');
 if(p&&EQ){const go=p.statut==='sortie',d=new Intl.DateTimeFormat('fr-CA',{weekday:'long',day:'numeric',month:'long',timeZone:'America/Toronto'}).format(new Date(p.depart));
  $('q-plan').innerHTML='<div class="section-heading"><h2>Sortie de déneigement</h2><span class="tag '+(go?'amber':'')+'">'+(go?'Sortie prévue':'Sortie possible')+'</span></div><div class="q-big q-day-only">'+esc(d)+'</div><div class="q-big-sub">L’heure de départ est confirmée par le responsable.</div><div class="q-figs"><div><strong>≈ '+n(planCm(p))+' cm</strong><span>Neige prévue</span><small class="q-range">probable entre '+n(p.fourchette_cm[0])+' et '+n(p.fourchette_cm[1])+' cm</small><small class="q-range">'+esc(planLbl(p))+'</small></div>'+(p.probabilite!=null?'<div><strong>'+p.probabilite+' %</strong><span>Probabilité de sortie</span></div>':'')+'</div>'+heightOdds(p.ensemble);
 }else if(p){const go=p.statut==='sortie';
  $('q-plan').innerHTML='<div class="section-heading"><h2>Plan de sortie</h2><span class="tag '+(go?'amber':'')+'">'+(go?'Sortie prévue':'Sortie possible')+'</span></div><div class="q-big">'+hhmm(p.depart)+'</div><div class="q-big-sub">'+(p.mode==='soir'?'Passage rapide en fin de journée':'Départ estimé')+' · '+esc(dayOf(p.depart))+(p.final?.type==='reprise_matin'?' · reprise le lendemain '+hhmm(p.final.heure):'')+'</div><div class="q-figs"><div><strong>≈ '+n(planCm(p))+' cm</strong><span>Neige prévue</span><small class="q-range">probable entre '+n(p.fourchette_cm[0])+' et '+n(p.fourchette_cm[1])+' cm</small><small class="q-range">'+esc(planLbl(p))+'</small></div>'+(p.probabilite!=null?'<div><strong>'+p.probabilite+' %</strong><span>Probabilité de sortie</span></div>':'<div><strong>'+n(state.plan_config?.seuil_cm||2)+' cm</strong><span>Seuil au sol</span></div>')+'<div><strong>'+(p.echeance?hhmm(p.echeance):'≈ '+hhmm(p.fin_tournee))+'</strong><span>'+(p.echeance?'Commercial prêt':'Fin de tournée')+'</span></div></div>'+heightOdds(p.ensemble)+'<div class="q-actions"><button class="linkish" data-open="plan">Plan détaillé ↗</button>'+opButton(localDay(p.depart),'sortie')+'</div>';
 }else $('q-plan').innerHTML='<div class="section-heading"><h2>Plan de sortie</h2><span class="tag green">Aucune sortie</span></div><div class="q-big q-calm">—</div><div class="q-big-sub">Aucune sortie prévue dans les 72 prochaines heures</div>'+(EQ?'':'<button class="linkish" data-open="plan">Plan détaillé ↗</button>');
 // Neige heure par heure, 12 prochaines heures
 const hsAll=hourlyPrecip(),hs=hsAll.slice(0,hourlyAll?72:24);
 $('q-hourly').innerHTML=hs.length?precipRows(hs)+(hsAll.length>24?'<button class="linkish" id="q-hourly-more" type="button">'+(hourlyAll?'Voir moins':'Voir 72 h')+'</button>':''):'<p class="muted">Aucune série horaire disponible.</p>';
 // Routes
 const r=state.routes,g=r?.resume?.gravite??null;
 $('q-roads-tag').textContent=g==null?'—':GRAV[g][0];$('q-roads-tag').className='tag '+(g==null?'':GRAV[g][1]);
 $('q-roads').textContent=r?(r.resume?.texte||'État non publié')+' · '+(r.evenements?.length||0)+' avertissement'+((r.evenements?.length||0)>1?'s':'')+' · '+(r.cameras?.length||0)+' caméras à proximité':'Données routières non disponibles.';
 // Prévisions 5 jours
 const r0=x=>x==null?null:Math.round(x)+0; // +0 : pas de « -0 »
 const hrL=t=>+new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',hour:'numeric',hourCycle:'h23'}).format(t),epSlots=new Set(epandOn().map(it=>{if(!it.depart)return (it.jour||'')+'|jour';const u=Date.parse(it.depart)-6*3600e3;return localDay(u)+'|'+(hrL(u)<12?'jour':'nuit')}));
 const H=halves(),hcell=(d,h)=>{const x=H[d.date+'|'+h];if(!x)return '<div class="q-half past"><em>'+(h==='jour'?'Jour':'Nuit')+'</em><span class="muted">—</span></div>';
  const sn=x.sn??0,rn=x.rn??0,t=h==='jour'?x.hi:x.lo,ico=sn>=0.5&&rn>=0.5?ICONS.mix:sn>=0.5?ICONS.snow:rn>=0.5?ICONS.rain:(()=>{const r=x.txt?riskOf(x.txt):(x.pop??0)>=50?'Nuage':'Soleil';return r==='Soleil'?(h==='nuit'?MOON:ICONS.sun):symbol([r])})();
  const q=sn>=0.5?'❄ '+n(r1(sn))+' cm':rn>=0.5?n(r1(rn))+' mm':'';
  return '<div class="q-half"><em>'+(h==='jour'?'Jour':'Nuit')+'</em><span class="q-ico">'+ico+'</span><strong>'+n(r0(t))+'°</strong><small class="pop">💧 '+(x.pop!=null?x.pop+' %':'—')+'</small><small class="q-qty">'+(q||'&nbsp;')+'</small>'+(epSlots.has(d.date+'|'+h)?FLAG_EP:'')+'</div>'};
 $('q-days').innerHTML=(state.consensus||[]).slice(0,5).map(d=>'<div class="q-day"><b>'+esc(new Intl.DateTimeFormat('fr-CA',{timeZone:'America/Toronto',weekday:'short',day:'numeric'}).format(new Date(d.date+'T12:00:00-05:00')))+'</b>'+hcell(d,'jour')+hcell(d,'nuit')+'</div>').join('');
 // Épandage : verglas confirmé, ou pluie / fonte puis regel (scripts/epandage.py)
 const ep=state.epandage,epBox=$('q-epand'),mo=new Date().getMonth()+1,hiver=mo>=11||mo<=4;
 epBox.hidden=!(ep?.length||(hiver&&ep));
 const epY=ep?epandOn():[],epW=ep?ep.length-epY.length:0;
 if(!epBox.hidden)epBox.innerHTML='<div class="section-heading"><h2>Épandage</h2><span class="tag '+(epY.length?'amber':ep.length?'':'green')+'">'+(epY.length?epY.length+' sortie'+(epY.length>1?'s':'')+' prévue'+(epY.length>1?'s':'')+(epW?' · '+epW+' à surveiller':''):ep.length?epW+' à surveiller':'Rien de prévu')+'</span></div>'+(ep.length?'<ul class="ep-list">'+ep.map(it=>{const on=(it.probabilite??100)>=EPAND_MIN;return '<li class="'+(on?'':'ep-watch')+'"><div class="ep-when">'+(EQ?'<strong class="ep-day">'+esc(dayOf(it.depart))+'</strong>':'<strong>'+hhmm(it.depart)+'</strong><span>'+esc(dayOf(it.depart))+'</span>')+'</div><div class="ep-what"><b>'+esc(it.produit)+(it.probabilite!=null?' · '+it.probabilite+' %':'')+'</b>'+(on?'<span class="flag-ep flag-big">🧂 Épandage à prévoir</span>':'<span class="ep-surv">à surveiller</span>')+'<span>'+(it.probabilite_detail?'Probabilité '+it.probabilite+' % ('+[['modeles','modèles'],['sites','sites'],['precipitation','précipitation NBM']].filter(([k])=>it.probabilite_detail[k]!=null).map(([k,l])=>l+' '+it.probabilite_detail[k]+' %').join(' · ')+') · ':'')+esc(it.raison)+(it.echeance&&!EQ?' · prêt pour '+hhmm(it.echeance):'')+(it.temp_min_c!=null?' · min. ≈ '+n(r0(it.temp_min_c))+' °C':'')+(it.avec_deneigement?' · avec la tournée de déneigement':'')+'</span></div>'+(EQ?'':'<div class="ep-op">'+opButton(localDay(it.depart),'epandage',(it.type==='verglas'?' data-verglas="1"':'')+' data-produit="'+esc(it.produit)+'"')+'</div>')+'</li>'}).join('')+'</ul>':'<p class="muted">Pas de verglas confirmé ni de regel après pluie ou fonte dans les 72 prochaines heures.</p>')+'<p class="ep-rule muted">'+esc(state.epandage_config?.produit||'Sel + calcium')+' jusqu’à '+n(state.epandage_config?.limite_sel_calcium_c??-18)+' °C, abrasif plus froid. Sous '+(state.epandage_config?.min_pct??30)+' % de probabilité, l’épandage n’est pas annoncé.</p>';
 bindOpeners();initMini();
}
let mini=null,miniLayer=null;
function initMini(){
 if(typeof L==='undefined'||$('operations').hidden)return;
 const layer=curLayer()==='Radar_1km_SfcPrecipType'?autoLayer():curLayer();
 if(!mini){mini=L.map('mini-map',{zoomControl:false,attributionControl:false,dragging:false,scrollWheelZoom:false,doubleClickZoom:false,touchZoom:false,boxZoom:false,keyboard:false}).setView([46.214,-70.486],8);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:12}).addTo(mini);
  mini.createPane('labelPane').style.zIndex=440;mini.getPane('labelPane').style.pointerEvents='none';mini.createPane('pointPane').style.zIndex=450;
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',{maxZoom:12,opacity:.7,pane:'labelPane'}).addTo(mini);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',{maxZoom:12,pane:'labelPane'}).addTo(mini);
  L.circleMarker([46.214,-70.486],{radius:6,color:'#fff',weight:2,fillColor:'#FFB81C',fillOpacity:1,pane:'pointPane'}).addTo(mini);
  mini.on('click',()=>tab('radar'))}
 setTimeout(async()=>{mini.invalidateSize();
  try{const last=(await layerTimes(layer)).times.at(-1),r=await smoothFrame({layer,time:last},mini),lay=L.imageOverlay(r.url,r.bounds,{interactive:false}).addTo(mini);if(miniLayer)mini.removeLayer(miniLayer);miniLayer=lay;
   $('mini-cap').textContent=(layer==='RADAR_1KM_RSNO'?'Neige':'Pluie')+' · observé à '+hhmm(last)}
  catch(_){if(!miniLayer)miniLayer=L.tileLayer.wms(GEOMET,{layers:layer,format:'image/png',transparent:true,version:'1.3.0',opacity:.8}).addTo(mini)}},80);
}
function openGroup(name,toggle=true,scroll=true){
 const groups=[...document.querySelectorAll('[data-group]')],cur=groups.find(g=>!g.hidden)?.dataset.group,show=toggle&&cur===name?null:name;
 groups.forEach(g=>g.hidden=g.dataset.group!==show);
 document.querySelectorAll('.sub-tabs [data-open]').forEach(b=>{b.classList.toggle('active',b.dataset.open===show);b.setAttribute('aria-selected',b.dataset.open===show)});
 if(!pendingRestore)saveUI();
 if(show&&scroll){const el=document.querySelector('[data-group="'+show+'"]');setTimeout(()=>el.scrollIntoView({behavior:'smooth',block:'start'}),30)}
}
function bindOpeners(){document.querySelectorAll('[data-open]').forEach(b=>{if(!b.dataset.bound){b.dataset.bound=1;b.addEventListener('click',()=>{if($('operations').hidden)tab('operations');openGroup(b.dataset.open,b.closest('.sub-tabs')!=null)})}})}
$('nav-more').addEventListener('click',()=>{const o=!$('nav').classList.contains('open');$('nav').classList.toggle('open',o);$('nav-more').setAttribute('aria-expanded',o)});
document.querySelectorAll('#nav [data-tab]').forEach(b=>b.addEventListener('click',()=>{$('nav').classList.remove('open');$('nav-more').setAttribute('aria-expanded','false')}));
function closeMobileMenu(){ $('nav').classList.remove('open'); $('nav-more').setAttribute('aria-expanded','false'); }
document.addEventListener('pointerdown',e=>{if(!$('nav').contains(e.target))closeMobileMenu()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMobileMenu()});
window.addEventListener('orientationchange',closeMobileMenu);

bindOpeners();
{const sv=readUI(),ok=sv&&sv.tab&&$(sv.tab)&&$(sv.tab).classList.contains('view');
 if(ok)pendingRestore={y:(sv.scrolls||{})[sv.tab]||0,groups:sv.groups||[]};
 if(ok)uiScrolls=sv.scrolls||{};
 tab(ok?sv.tab:homeTab())}
load();

// Android (Chrome, Edge, Samsung) : bouton d'installation directe quand le navigateur le permet.
let installEvt=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvt=e;const b=$('install-btn');if(b)b.hidden=false});
window.addEventListener('appinstalled',()=>{const b=$('install-btn');if(b)b.hidden=true});
document.addEventListener('click',async e=>{if(e.target.id!=='install-btn'||!installEvt)return;installEvt.prompt();await installEvt.userChoice.catch(()=>{});installEvt=null;e.target.hidden=true});

// Journal des opérations : bouton « ✓ Fait » (version complète) -> boîte aux lettres ntfy -> robot -> data/operations.json.
// La confirmation s'affiche tout de suite sur ce téléphone (mémoire locale) en attendant le prochain passage du robot.
const OPS_TOPIC='https://ntfy.sh/dulac-deneigement-operations-6ba217',OP_LBL={epandage:'Épandage',sortie:'Sortie de déneigement',verglas:'Verglas observé'};
const localDay=v=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto'}).format(v?new Date(v):new Date());
function opsLocal(){try{return JSON.parse(localStorage.getItem('ops-local')||'{}')}catch(_){return{}}}
function opsMerged(){const o=state?.operations||{},m={};
 for(const [k,v] of Object.entries(o.confirmes||{}))m[k]={...v,etat:'confirme'};
 for(const [k,v] of Object.entries(o.refuses||{}))m[k]={...v,etat:'refuse'};
 const up=Date.parse(o.mis_a_jour||0)||0;
 for(const [k,v] of Object.entries(opsLocal())){if(v.t<=up)continue;const [date,type]=k.split(':');if(v.action==='annule')delete m[k];else m[k]={date,type,produit:v.produit||null,etat:v.action}}
 return m}
const opState=(date,type)=>opsMerged()[date+':'+type]?.etat||null;
function opButton(date,type,extra=''){if(opsQueue[date+':'+type])return '<span class="tag amber">En attente d’envoi</span>';const s=opState(date,type);
 return s==='confirme'?'<span class="tag green op-done">Fait ✓</span>':s==='refuse'?'<span class="tag op-done">Pas fait</span>':'<button class="op-btn" data-op="confirme" data-type="'+type+'" data-date="'+date+'"'+extra+'>✓ Fait</button>'}
// Une confirmation non transmise reste dans la file locale, distincte du journal partagé.
const OPS_PENDING_KEY='ops-pending-v1';
let opsQueue={};try{opsQueue=JSON.parse(localStorage.getItem(OPS_PENDING_KEY)||'{}')||{}}catch(_){}
let opsSync=null,opsError='',opsStorageOK=true;
function saveOpsQueue(){try{localStorage.setItem(OPS_PENDING_KEY,JSON.stringify(opsQueue));opsStorageOK=true}catch(_){opsStorageOK=false}}
function queueOp(action,type,date,extra={}){
 const key=date+':'+type;
 opsQueue[key]={action,type,date,produit:extra.produit||null,t:Date.now()};
 saveOpsQueue();
}
function opsErrorText(status){
 if(status===429)return 'Service saturé (429)';
 if(status===401||status===403)return 'Service d’enregistrement refusé ('+status+')';
 return status?'Service d’enregistrement indisponible (HTTP '+status+')':navigator.onLine===false?'Connexion hors ligne':'Service d’enregistrement injoignable';
}
async function postOp(v){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
 try{const r=await fetch(OPS_TOPIC,{method:'POST',body:JSON.stringify({action:v.action,type:v.type,date:v.date,produit:v.produit}),signal:ctrl.signal});
  if(!r.ok){opsError=opsErrorText(r.status);return false}
  return true
 }catch(_){opsError=opsErrorText();return false}finally{clearTimeout(timer)}
}
function flushOps(){
 if(EQ)return Promise.resolve(false);
 if(opsSync)return opsSync;
 opsSync=(async()=>{
  while(Object.keys(opsQueue).length){
   const [key,v]=Object.entries(opsQueue)[0];
   if(!await postOp(v))return false;
   const l=opsLocal();l[key]={action:v.action,t:Date.now(),produit:v.produit};
   try{localStorage.setItem('ops-local',JSON.stringify(l))}catch(_){}
   if(opsQueue[key]===v){delete opsQueue[key];saveOpsQueue()}
  }
  opsError='';return true
 })().finally(()=>{opsSync=null});
 return opsSync
}
function renderOpsViews(){if(state){renderQuick();renderSeason();renderOpsLog()}}
async function retryOps(manual=false){
 if(EQ||!Object.keys(opsQueue).length)return;
 const ok=await flushOps();renderOpsViews();
 if(manual&&!ok)alert(opsError+'. '+(opsStorageOK?'Confirmation conservée sur ce téléphone, nouvel essai automatique.':'Le stockage local est indisponible : garde l’application ouverte et réessaie.'));
}
async function sendOp(action,type,date,extra={}){
 queueOp(action,type,date,extra);
 if(extra.verglas&&action==='confirme')queueOp('confirme','verglas',date);
 await retryOps(true);
}
if(!EQ){
 window.addEventListener('online',()=>retryOps());
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)retryOps()});
 setInterval(()=>{if(!document.hidden)retryOps()},120000);
 setTimeout(()=>retryOps(),1500);
}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-op]');if(!b||EQ)return;
 const {op,type,date,produit,verglas}=b.dataset;b.disabled=true;
 await sendOp(op,type,date,{produit,verglas:verglas==='1'});
 b.disabled=false;renderOpsViews()});
document.addEventListener('click',async e=>{if(e.target.id!=='op-add'||EQ)return;const d=$('op-date').value,t=$('op-type').value;if(!d)return;
 e.target.disabled=true;await sendOp('confirme',t,d,t==='epandage'?{produit:state?.epandage_config?.produit||''}:{});e.target.disabled=false;renderOpsViews()});
document.addEventListener('click',async e=>{const b=e.target.closest('#op-retry');if(!b||EQ)return;b.disabled=true;await retryOps(true);b.disabled=false});
function renderOpsLog(){const box=$('ops-log');if(!box||EQ||!state)return;
 const today=localDay(),from=localDay(Date.now()-14*86400e3),m=opsMerged(),start=state.climate?.start||'0000';
 const todo=Object.values(state.operations?.prevus||{}).filter(p=>p.date<=today&&p.date>=from&&!m[p.date+':'+p.type]).sort((a,b)=>b.date.localeCompare(a.date));
 const done=Object.values(m).filter(v=>v.etat==='confirme'&&v.date>=start).sort((a,b)=>b.date.localeCompare(a.date));
 const cnt=t=>done.filter(v=>v.type===t).length,dl=d=>esc(dayOf(d+'T12:00:00'));
 box.innerHTML='<div class="section-heading"><h3>Journal des opérations</h3><span class="tag">'+cnt('epandage')+' épandage'+(cnt('epandage')>1?'s':'')+' · '+cnt('sortie')+' sortie'+(cnt('sortie')>1?'s':'')+' · '+cnt('verglas')+' verglas</span></div>'
  +(Object.keys(opsQueue).length?'<div role="status"><p class="muted">'+esc(opsError||'Synchronisation en attente')+' · '+(opsStorageOK?'Conservé sur ce téléphone':'Stockage local indisponible')+'</p><ul class="ops-list">'+Object.values(opsQueue).map(v=>'<li><span><b>'+dl(v.date)+'</b> · '+OP_LBL[v.type]+' · '+({confirme:'Fait',refuse:'Pas fait',annule:'Annulation'}[v.action])+'</span><span class="tag amber">À envoyer</span></li>').join('')+'</ul><button class="op-btn" id="op-retry">Réessayer l’envoi</button></div>':'')
  +(todo.length?'<p class="muted">Annoncé par l’app, à confirmer :</p><ul class="ops-list">'+todo.map(p=>'<li><span><b>'+dl(p.date)+'</b> · '+OP_LBL[p.type]+(p.probabilite!=null?' ('+p.probabilite+' %)':'')+(p.produit?' · '+esc(p.produit):'')+'</span><span>'+opButton(p.date,p.type,(p.verglas?' data-verglas="1"':'')+(p.produit?' data-produit="'+esc(p.produit)+'"':''))+' <button class="op-btn op-no" data-op="refuse" data-type="'+p.type+'" data-date="'+p.date+'">✗ Pas fait</button></span></li>').join('')+'</ul>':'')
  +'<div class="ops-add"><input type="date" id="op-date" max="'+today+'" value="'+today+'" aria-label="Date"><select id="op-type" aria-label="Opération"><option value="epandage">Épandage</option><option value="verglas">Verglas observé</option><option value="sortie">Sortie de déneigement</option></select><button class="op-btn" id="op-add">+ Ajouter</button></div>'
  +(done.length?'<ul class="ops-list">'+done.slice(0,12).map(v=>'<li><span><b>'+dl(v.date)+'</b> · '+OP_LBL[v.type]+(v.produit?' · '+esc(v.produit):'')+'</span><button class="linkish op-no" data-op="annule" data-type="'+v.type+'" data-date="'+v.date+'">annuler</button></li>').join('')+'</ul>':'<p class="muted">Aucune opération confirmée cet hiver.</p>')
  +'<p class="footnote">« ✓ Fait » sur une sortie ou un épandage annoncé, ou + Ajouter pour une opération que l’app n’avait pas vue. Le verglas confirmé s’ajoute aux jours de verglas de Mon hiver (la station ne mesure pas la pluie verglaçante). Après envoi, le robot l’inscrit au prochain passage. Les confirmations en attente restent sur ce téléphone et sont renvoyées automatiquement.</p>'}

document.addEventListener('click',e=>{if(!e.target.closest('#q-hourly-more'))return;hourlyAll=!hourlyAll;try{sessionStorage.setItem('deneigement-hourly-all',hourlyAll?'1':'0')}catch(_){}if(state)renderQuick()});

// Indice de défilement des tableaux larges : fondu (classes sc-l / sc-r) + courte phrase sous le tableau.
function hintScroll(){
 document.querySelectorAll('.table-scroll').forEach(el=>{
  if(el.offsetParent===null)return;
  const max=el.scrollWidth-el.clientWidth;
  el.classList.toggle('sc-r',max>2&&el.scrollLeft<max-2);el.classList.toggle('sc-l',max>2&&el.scrollLeft>2);
  if(max>2&&!el.nextElementSibling?.classList.contains('scroll-hint'))el.insertAdjacentHTML('afterend','<p class="scroll-hint">Glisse le tableau vers la gauche pour voir la suite →</p>');
 });
}
{let raf=0;const later=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(hintScroll)};
 document.addEventListener('scroll',e=>{if(e.target.classList?.contains('table-scroll'))later()},true);
 addEventListener('resize',later);addEventListener('load',later);
 new MutationObserver(later).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});}

// Hauteur réelle de la barre du bas (zone sûre comprise) : le bas de la page lui laisse exactement cette place.
{const nav=document.getElementById('nav');if(nav){const fit=()=>{if(nav.classList.contains('open')||getComputedStyle(nav).position!=='fixed')return;document.documentElement.style.setProperty('--nav-h',Math.ceil(nav.getBoundingClientRect().height)+'px')};
 try{new ResizeObserver(fit).observe(nav)}catch(_){}addEventListener('resize',fit);fit()}}
