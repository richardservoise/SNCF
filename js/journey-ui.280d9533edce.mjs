import {nextTrains,trainKey,trainDayLabel,travelLeg,dayTrains} from './train-times.280d9533edce.mjs';
import {fetchAlerts,alertsFor,SNCF_TRAFFIC_URL} from './alerts.280d9533edce.mjs';
import {initRoad,currentRoad} from './road.280d9533edce.mjs';
import {planJourney,PROFILES,hhmm,trainSeconds} from './journeys.280d9533edce.mjs';
import {fetchTraffic,TRAFFIC_OFFICIAL,trafficIndicator} from './traffic.280d9533edce.mjs';
import {parisClock} from './watch.280d9533edce.mjs';
const $=id=>document.getElementById(id);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const formatLocalDate=s=>new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(s));
const localDate=s=>Number.isFinite(Date.parse(s))?formatLocalDate(s):'date non précisée';
// mode : sens automatique (matin/après-midi) ou choisi dans « Choisir un autre train ».
// free : train choisi dans la liste complète, calculé sans tenir compte de l’heure ni de la position.
let mode='auto';let trainId='auto';let free=false;let sncfAlerts=null;
let profile='richard',walk=5,safety=5,access=0,latest=null,metro=null,metroPromise,traffic=null,metroError=false;
try{const settings=JSON.parse(localStorage.getItem('mes-trains-metro-v2')||'{}');if(PROFILES[settings.profile])profile=settings.profile;for(const [key,assign] of [['walk',v=>walk=v],['safety',v=>safety=v],['access',v=>access=v]])if(Number.isFinite(settings[key])&&settings[key]>=0&&settings[key]<=30)assign(settings[key]);}catch{}
const save=()=>{try{localStorage.setItem('mes-trains-metro-v2',JSON.stringify({profile,walk,safety,access}))}catch{}};
function updateControls(){
 document.querySelectorAll('[data-profile]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.profile===profile)));
 for(const [id,v] of [['walk-margin',walk],['safety-margin',safety],['station-access',access]])$(id).value=v;
}
function drawTraffic(){
 for(const line of ['M2','M1']){
  const view=trafficIndicator(traffic?.[line]),person=line==='M2'?'Richard':'Louis',station=line==='M2'?'Mons Sarts':'Pont de Bois';
  const target=$('traffic-'+line);target.hidden=PROFILES[profile].line!==line;target.className='traffic-card glass traffic-'+view.tone;
  const checked=traffic?'Vérifié le '+localDate(traffic.checkedAt):'Source indisponible pour le moment';
  target.innerHTML='<div class="traffic-head"><span class="line-badge '+line+'">'+line+'</span><div><strong>'+person+'</strong><span class="traffic-route">Lille-Flandres ↔ '+station+'</span></div></div><div class="traffic-status"><span class="traffic-light" aria-hidden="true"></span>'+view.label+'</div>';
  if(view.tone==='bad')target.innerHTML+='<div class="traffic-reasons">'+view.messages.map(m=>'<p>'+escape(m.text)+'</p>').join('')+'</div>';
  target.innerHTML+='<span class="traffic-note">'+escape(checked)+(view.tone==='good'?' · Selon les alertes reçues':view.tone==='unknown'?' · Information absente ou trop ancienne':'')+'</span>';
  if(view.tone!=='good')target.innerHTML+='<a href="'+TRAFFIC_OFFICIAL+'" target="_blank" rel="noopener">Vérifier sur Ilévia ↗</a>';
 }
}

const icons={car:'<path d="m5 8 2-4h10l2 4M3 9h18v10H3zM6 19v2m12-2v2M3 13h18"/><circle cx="6" cy="16" r="1"/><circle cx="18" cy="16" r="1"/>',train:'<rect x="5" y="3" width="14" height="16" rx="4"/><path d="M5 11h14M12 3v8M8 22l2-3m6 3-2-3"/><path d="M8 15h1m6 0h1"/>',walk:'<circle cx="14" cy="4" r="2"/><path d="m8 22 3-7-3-4 4-4 3 5 4 1M5 12l3-3m3 6 5 3 1 4"/>',metro:'<circle cx="12" cy="12" r="9"/><path d="M7 16V8l5 5 5-5v8"/>'};
const icon=type=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[type]+'</svg>';
const step=(start,end,title,route,detail,type,line='')=>'<li class="journey-step '+type+' '+line+'"><div class="segment-time"><strong>'+hhmm(start)+'</strong><span>'+hhmm(end)+'</span></div><span class="segment-icon">'+icon(type)+'</span><div class="step-copy"><span class="transport-label">'+(type==='car'?'Voiture':type==='train'?'Train TER':type==='walk'?'À pied':'Métro '+line)+' · '+Math.ceil((end-start)/60)+' min</span><strong>'+escape(title)+'</strong><span class="segment-route">'+escape(route)+'</span><span class="segment-detail">'+escape(detail)+'</span></div></li>';

function errorTitle(code){return ({'train-cancelled':'Ce train est supprimé par la SNCF.','train-missing':'Ce train n’est pas disponible à cette date.','metro-date':'Pas d’horaires métro pour cette date.','no-metro':'Plus de métro prévu pour ce trajet aujourd’hui.','missed-connection':'Ce train n’est plus atteignable avec vos marges.','no-train':'Aucun de ces trains n’est accessible avec vos marges.'})[code]||'Correspondance indisponible.'}
// Statut SNCF d’un train : suppression, terminus modifié, retard, train ajouté ou horaire prévu.
export function trainStatus(t){
 if(t.partial)return {label:'Terminus modifié',tone:'cancelled',detail:'Le train ne dessert plus '+(t.direction==='morning'?'Lille-Flandres':'Armentières')+' selon la SNCF'};
 if(t.cancelled)return {label:'Supprimé',tone:'cancelled',detail:'Train supprimé selon la SNCF'};
 const arrival=Number.isFinite(t.arrivalDelay)&&t.arrivalDelay!==t.delay&&t.arrivalDelay>0?' · arrivée +'+t.arrivalDelay+' min':'';
 const added=t.added?'Train ajouté · ':'';
 if(t.realtime){
  if(t.delay>0)return {label:'+'+t.delay+' min',tone:'late',detail:added+'Retard SNCF : +'+t.delay+' min au départ'+arrival};
  if(t.delay<0)return {label:'En avance',tone:'good',detail:added+'Départ avancé de '+(-t.delay)+' min selon la SNCF'+arrival};
  return {label:arrival?'Arr. +'+t.arrivalDelay+' min':'À l’heure',tone:arrival?'late':'good',detail:added+'À l’heure au départ selon la SNCF'+arrival};
 }
 if(t.added)return {label:'Ajouté',tone:'',detail:'Train ajouté par la SNCF'};
 return {label:t.uncertain?'Incertain':'Prévu',tone:'',detail:t.uncertain?'Prévision SNCF incertaine':'Horaire prévu · temps réel non confirmé'};
}
// Un train mérite une alerte seulement s’il est en retard, supprimé, avancé ou ajouté ; sinon rien n’est affiché.
const noteworthy=t=>!!t&&(t.cancelled||t.added||(t.realtime&&t.delay!==0)||t.arrivalDelay>0);
const METRO_INCIDENT_BUFFER=10;
const currentLeg=(day,now)=>mode==='auto'?travelLeg(day,now):mode;
function renderAllTrains(trains,day,now,direction){
 const all=dayTrains(trains,day,{direction}),clock=parisClock(now),nowSeconds=day===clock.date?clock.minute*60+now.getUTCSeconds():-1;
 document.querySelectorAll('[data-dir]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.dir===mode)));
 $('all-trains-label').textContent=(free?'Train choisi librement':'Choisir un autre train')+' · '+all.length+' départs';
 $('train-auto').hidden=!free&&mode==='auto';
 $('all-trains').innerHTML=all.length?all.map(t=>{
  const departure=trainSeconds(t,'departure',day),arrival=trainSeconds(t,'arrival',day),st=trainStatus(t),past=departure<nowSeconds;
  return '<button type="button" class="day-train '+st.tone+(past?' past':'')+'" data-train="'+escape(trainKey(t))+'" data-free="1" aria-pressed="'+(free&&trainId===trainKey(t))+'" title="'+escape(st.detail)+'"><strong>'+hhmm(departure)+'</strong><span>→ '+hhmm(arrival)+' · TER '+escape(t.number)+(t.platform?' · voie '+escape(t.platform):'')+(past?' · parti':'')+'</span><small>'+escape(st.label)+'</small></button>';
 }).join(''):'<p class="next-train-empty">Aucun train direct ce jour dans ce sens.</p>';
 return all;
}
function renderNextTrains(trains,day,now){
 const direction=currentLeg(day,now)==='out'?'morning':'evening';
 const next=nextTrains(trains,day,now,{direction});
 const all=renderAllTrains(trains,day,now,direction);
 if(free?!all.some(t=>trainKey(t)===trainId):!next.some(t=>trainKey(t)===trainId)){trainId='auto';free=false;$('train-auto').hidden=mode==='auto'}
 $('next-trains-label').textContent=direction==='morning'?'Armentières → Lille':'Lille → Armentières';
 $('next-trains').innerHTML=next.length?next.map(t=>{
  const departure=trainSeconds(t,'departure',day),arrival=trainSeconds(t,'arrival',day),date=trainDayLabel(departure,day);
  const st=trainStatus(t);
  // Comme les écrans en gare : horaire prévu en grand, nouvel horaire et retard à part.
  const planned=trainSeconds({...t,expectedDeparture:undefined},'departure',day),moved=t.realtime&&hhmm(planned)!==hhmm(departure);
  return '<button type="button" class="next-train '+(st.tone==='late'?'late':'')+'" data-train="'+escape(trainKey(t))+'" aria-pressed="'+(trainId===trainKey(t))+'" title="'+escape(st.detail)+'"><span class="next-train-day">'+(date||(t.added?'Ajouté':'Départ'))+'</span><strong>'+hhmm(planned)+(moved?'<em>prévu</em>':'')+'</strong><span class="nt-route"><b>'+(date?escape(date)+' · ':'')+(moved?'Départ annoncé à '+hhmm(departure):'Arrivée '+hhmm(arrival))+'</b>TER '+escape(t.number)+(t.platform?' · voie '+escape(t.platform):'')+'</span>'+(noteworthy(t)?'<small class="pill '+st.tone+'">'+escape(st.label)+'</small>':'<small></small>')+'</button>';
 }).join(''):'<p class="next-train-empty">Aucun prochain départ disponible dans les horaires chargés.</p>';
 document.querySelectorAll('[data-train]').forEach(b=>b.onclick=()=>{trainId=b.dataset.train;free=b.dataset.free==='1';if(free)$('all-trains-panel').open=false;render()});
 renderSncfInfo(trains,day,now,direction);
 return next;
}
// Encadré « Infos SNCF » : perturbations transmises pour le sens affiché et messages SNCF (travaux, incidents).
function renderSncfInfo(trains,day,now,direction){
 const target=$('sncf-info');if(!target)return;
 const clock=parisClock(now),nowSeconds=day===clock.date?clock.minute*60-1800:-1;
 const list=dayTrains(trains,day,{direction}).filter(t=>trainSeconds(t,'departure',day)>=nowSeconds);
 const issues=list.filter(noteworthy);
 const messages=alertsFor(sncfAlerts,list,day,+now);
  if(!issues.length&&!messages.length){target.hidden=true;target.innerHTML='';return}
 const bad=issues.some(t=>t.cancelled)||messages.some(m=>/^(verySevere|severe)$/.test(m.severity||''));
 target.hidden=false;target.className='sncf-info glass'+(bad?' bad':issues.length||messages.length?' warn':'');
 let html='<h3>Autres trains · '+(direction==='morning'?'vers Lille':'vers Armentières')+'</h3>';
 if(issues.length)html+='<ul>'+issues.map(t=>{const st=trainStatus(t);return '<li><strong>'+hhmm(trainSeconds({...t,expectedDeparture:undefined},'departure',day))+'</strong> TER '+escape(t.number)+' : '+escape(st.detail)+(t.realtime&&!t.cancelled&&t.delay?' (départ '+hhmm(trainSeconds(t,'departure',day))+')':'')+'</li>'}).join('')+'</ul>';

 for(const m of messages.slice(0,5))html+='<details><summary>'+escape(m.summary||m.reason||'Perturbation signalée par la SNCF')+(m.trains.length?' · TER '+m.trains.map(escape).join(', '):'')+'</summary>'+(m.reason&&m.summary&&m.reason!==m.summary?'<p>Cause : '+escape(m.reason)+'</p>':'')+(m.description?'<p>'+escape(m.description)+'</p>':'')+(m.periods[0]?.start?'<p class="muted">Du '+escape(localDate(m.periods[0].start))+(m.periods[0].end?' au '+escape(localDate(m.periods[0].end)):'')+'</p>':'')+'</details>';
 html+='<a href="'+SNCF_TRAFFIC_URL+'" target="_blank" rel="noopener">Info trafic TER Hauts-de-France ↗</a>';
 if(!sncfAlerts)html+=' <span class="muted">· messages SNCF non disponibles</span>';
 target.innerHTML=html;
}
function render(){
 if(!latest)return;
 const {data,day}=latest;const now=new Date();const next=renderNextTrains(data.trains,day,now);updateControls();drawTraffic();const road=currentRoad(day,now);
 const roadOk=road.active&&!!road.totalSeconds,filterRoad=roadOk&&road.filter!==false;
 if(road.blocked&&currentLeg(day,now)==='out'){$('journey-result').innerHTML='<div class="connection-alert">Calculez votre temps de route pour choisir un train accessible, ou indiquez que vous êtes déjà à la gare.</div>';return}
 if(!metro){$('journey-result').innerHTML='<p>'+(metroError?'Impossible de charger les horaires Ilévia. Utilisez Actualiser pour réessayer.':'Chargement des horaires métro officiels…')+'</p>';return}
 const p=PROFILES[profile];
 // Incident récent signalé par Ilévia sur la ligne : marge métro renforcée au retour.
 const metroIncident=['interrupted','alert'].includes(traffic?.[p.line]?.state);
 const result=planJourney({trains:data.trains,metro,profile,mode,day,now,walk,safety,access,trainId,free,originAccess:filterRoad?road.totalSeconds:0,metroBuffer:metroIncident?METRO_INCIDENT_BUFFER:0});
 $('journey-mode-label').textContent=(result.leg==='out'?'Vers Lille':'Retour vers Armentières')+' · '+new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'}).format(now)+' Paris';
 const blocked=traffic?.[p.line]?.state==='interrupted';
 // Statut SNCF du train affiché, repris à côté de « Trajet du jour » : retard, suppression ou rien.
 const ht=result.train,headStatus=!ht?null:ht.partial?{tone:'cancelled',text:'Terminus modifié'}:ht.cancelled?{tone:'cancelled',text:'Train supprimé'}:ht.realtime&&ht.delay>0?{tone:'late',text:'Retard +'+ht.delay+' min'}:ht.arrivalDelay>0?{tone:'late',text:'Arrivée +'+ht.arrivalDelay+' min'}:null;
 let html='<div class="journey-heading"><div><span class="journey-kicker">'+escape(p.name)+' · '+(result.current?'TRAJET DU JOUR':'PRÉVISION À LA DATE CHOISIE')+(headStatus?' <span class="pill '+headStatus.tone+' head-status" role="status">'+escape(headStatus.text)+'</span>':'')+'</span><h2>'+(result.leg==='out'?(roadOk?'Votre position → ':'Armentières → ')+p.station:p.station+' → Armentières')+'</h2></div><span class="line-badge '+p.line+'">'+p.line+'</span></div>';
 html+='<p class="journey-direction">Métro '+p.line+' · direction '+escape(result.metro?.direction||(result.leg==='out'?p.out:p.back))+'</p>';
 if(blocked)html+='<div class="connection-alert" role="alert">Une interruption récente est signalée sur '+p.line+'. Cette correspondance théorique n’est pas confirmée : consultez Ilévia avant de partir.</div>';
 if(result.metroBuffer&&result.leg==='back')html+='<div class="train-alert" role="alert"><strong>Incident récent sur '+p.line+'.</strong> '+result.metroBuffer+' min de marge en plus sont prévues entre le métro et le train.</div>';
 if(result.error==='train-cancelled'&&result.train){const st=trainStatus(result.train),alt=result.alternative;html+='<div class="train-alert bad" role="alert"><strong>TER '+escape(result.train.number)+' de '+hhmm(trainSeconds({...result.train,expectedDeparture:undefined},'departure',day))+' : '+escape(st.label.toLowerCase())+'.</strong> '+escape(st.detail)+'.'+(alt?'<br><button type="button" data-alt="'+escape(trainKey(alt))+'">Autre train possible : '+hhmm(trainSeconds(alt,'departure',day))+(alt.realtime&&alt.delay>0?' (+'+alt.delay+' min)':'')+'</button>':'')+'</div>'+situationNotes(result.train,day,now)}
 if(result.error){if(result.error!=='train-cancelled'||!result.train)html+='<div class="connection-alert">'+errorTitle(result.error)+'</div>';if(!next.length)html+='<p class="journey-description">Aucun prochain train disponible. Essayez une autre date.</p>';html+=result.error==='train-cancelled'?'<a class="journey-link" href="'+SNCF_TRAFFIC_URL+'" target="_blank" rel="noopener">Info trafic TER Hauts-de-France ↗</a>':'<a class="journey-link" href="'+TRAFFIC_OFFICIAL+'" target="_blank" rel="noopener">Horaires et trafic Ilévia ↗</a>';
 }else{
  const t=result.train,m=result.metro;const steps=[];
  const departure=result.leg==='out'?trainSeconds(t,'departure',day)-(roadOk?road.totalSeconds:0):m.departure-access*60;
  const arrival=result.leg==='out'?m.arrival:trainSeconds(t,'arrival',day);
  // Carte « Live Activity » : compte à rebours, progression sur l’heure qui précède, horaires et statut SNCF.
  const nowSecs=parisClock(now).minute*60+now.getUTCSeconds();const leaveAt=result.leg==='out'&&t&&trainSeconds(t,'departure',day)>=nowSecs?departure:m.departure-access*60;const delta=Math.ceil((leaveAt-nowSecs)/60);
  const big=blocked?'À vérifier':result.past?'Parti':result.current?(delta>0?(delta>=60?Math.floor(delta/60)+' h '+String(delta%60).padStart(2,'0'):delta+' min'):'Maintenant'):escape(day.split('-').reverse().slice(0,2).join('/'));
  const caption=blocked?'trajet théorique à revalider':result.past?'train déjà parti · affiché à titre indicatif':result.current?(delta>0?'avant de partir':'départ imminent · vérifiez le passage'):'prévision à la date choisie';
  const st=t?trainStatus(t):null;
  const alert=noteworthy(t)&&!(t.realtime&&t.delay<0&&!t.arrivalDelay);
  html+='<section class="trip-overview'+(alert?' alert':'')+'" aria-label="Horaires du trajet"><div class="countdown"><strong>'+big+'</strong><span>'+caption+'</span></div>'+(result.current&&!result.past&&delta>0&&delta<=60?'<div class="progress" aria-hidden="true"><i style="width:'+Math.round((1-delta/60)*100)+'%"></i></div>':'')+'<div class="times"><div><span>Départ '+(trainDayLabel(departure,day)?trainDayLabel(departure,day)+' · ':'· ')+(result.leg==='out'?(roadOk?'votre position':'Armentières'):escape(p.station))+'</span><strong>'+hhmm(departure)+'</strong></div><i aria-hidden="true">→</i><div><span>Arrivée '+(trainDayLabel(arrival,day)?trainDayLabel(arrival,day)+' · ':'· ')+(result.leg==='out'?escape(p.station):'Armentières')+'</span><strong>'+hhmm(arrival)+'</strong></div></div>'+(t?'<div class="pills"><span class="pill">TER '+escape(t.number)+'</span>'+(noteworthy(t)?'<span class="pill '+st.tone+'">'+escape(st.label)+'</span>':'')+(t.platform?'<span class="pill">Voie '+escape(t.platform)+'</span>':'')+(result.leg==='back'&&Number.isFinite(result.slack)?'<span class="pill'+(result.slack<5?' late':'')+'">'+Math.floor(result.slack)+' min de marge à Lille-Flandres</span>':'')+'</div>':'')+'<p>'+Math.ceil((arrival-departure)/60)+' min · '+(roadOk?'voiture, train et métro':'train + métro '+p.line)+'</p></section>';
  if(t){
   if(t.realtime&&t.delay>0)html+='<div class="train-alert" role="alert"><strong>Retard de '+t.delay+' min.</strong> Départ prévu '+hhmm(trainSeconds({...t,expectedDeparture:undefined},'departure',day))+', annoncé '+hhmm(trainSeconds(t,'departure',day))+'. '+(result.leg==='back'?'Par prudence, le métro conseillé reste calé sur l’horaire prévu : le retard peut être rattrapé.':'La correspondance est recalculée.')+'</div>';
   else if(t.arrivalDelay>0)html+='<div class="train-alert" role="alert"><strong>Arrivée retardée de '+t.arrivalDelay+' min</strong> selon la SNCF. La correspondance est recalculée.</div>';
   if(result.past)html+='<div class="train-alert">Ce train est déjà parti : correspondance affichée à titre indicatif.</div>';
   else if(roadOk&&result.leg==='out'&&trainSeconds(t,'departure',day)<parisClock(now).minute*60+now.getUTCSeconds()+road.totalSeconds&&result.current)html+='<div class="train-alert">Avec votre position, il fallait partir à '+hhmm(trainSeconds(t,'departure',day)-road.totalSeconds)+' : ce train risque de ne plus être atteignable. Choix conservé car le filtre de position '+(filterRoad?'ne s’applique pas à un train choisi dans la liste':'est désactivé')+'.</div>';
   html+=situationNotes(t,day,now);}
  if(result.leg==='out'){
   const td=trainSeconds(t,'departure',day),ta=trainSeconds(t,'arrival',day);
   if(roadOk){const driving=Math.ceil(road.route.durationSeconds/60)*60;steps.push(step(departure,departure+driving,'Rejoindre la gare d’Armentières','Votre position → place de la Gare',road.route.source==='manual'?'Durée saisie · sans trafic en direct':'OSRM · estimation sans trafic routier en direct','car'));steps.push(step(departure+driving,td,'Stationner et rejoindre le quai','Gare d’Armentières',road.parking+' min de stationnement et accès au quai + '+road.buffer+' min de prudence','walk'))}

   steps.push(step(td,ta,'Armentières → Lille-Flandres','TER '+t.number+(t.platform?' · Voie '+t.platform:''),t.realtime?'Horaire SNCF actualisé':'Horaire prévu','train'));
   steps.push(step(ta,result.ready,'Correspondance à Lille-Flandres','Quai du train → quai du métro',walk+' min de marche · puis '+Math.max(0,Math.floor((m.departure-result.ready)/60))+' min d’attente','walk'));
   steps.push(step(m.departure,m.arrival,'Lille-Flandres → '+p.station,'Direction '+m.direction,'Passage prévu Ilévia','metro',p.line));
  }else{
   if(access)steps.push(step(m.departure-access*60,m.departure,'Rejoindre '+p.station,'Point de départ → quai du métro',access+' min d’accès selon votre réglage','walk'));
   steps.push(step(m.departure,m.arrival,p.station+' → Lille-Flandres','Direction '+m.direction,'Passage prévu Ilévia','metro',p.line));
   steps.push(step(m.arrival,m.arrival+walk*60,'Correspondance à Lille-Flandres','Quai du métro → quai du train',walk+' min de marche · puis '+Math.floor(result.slack)+' min de marge avant l’horaire prévu du train'+(result.metroBuffer?' (marge renforcée de '+result.metroBuffer+' min : incident '+p.line+' signalé)':''),'walk'));
   steps.push(step(trainSeconds(t,'departure',day),trainSeconds(t,'arrival',day),'Lille-Flandres → Armentières','TER '+t.number+(t.platform?' · Voie '+t.platform:''),t.realtime?'Horaire SNCF actualisé':'Horaire prévu','train'));
  }
  const glance=(time,type,label,line='')=>'<div class="glance-mode '+type+' '+line+'"><span class="segment-icon">'+icon(type)+'</span><strong>'+hhmm(time)+'</strong><span>'+label+'</span></div>';
  const connector='<span class="glance-walk">'+icon('walk')+'<span>→</span></span>';
  const rail=glance(trainSeconds(t,'departure',day),'train','TER '+escape(t.number));
  const tube=glance(m.departure,'metro',p.line,p.line);
  html+='<div class="route-glance glass" role="group" aria-label="Résumé du parcours">'+(result.leg==='out'?(roadOk?glance(departure,'car','Voiture')+connector:'')+rail+connector+tube:tube+connector+rail)+'</div>';
  const routeDetail='<details class="route-card glass" aria-label="Étapes du parcours"><summary><span>Détail des '+steps.length+' étapes</span><span aria-hidden="true">⌄</span></summary><ol class="journey-timeline">'+steps.join('')+'</ol></details>';
  html+=routeDetail;
 }
 html+='<p class="journey-description">Métro : horaires prévus. Les trois prochains trains sont actualisés selon l’heure de Paris, sans créneau fixe. Les retards disponibles et vos marges sont pris en compte.</p>';
 $('journey-result').innerHTML=html;
 document.querySelectorAll('[data-alt]').forEach(b=>b.onclick=()=>{trainId=b.dataset.alt;free=true;render()});
 document.querySelectorAll('[data-train]').forEach(b=>{const chosen=!!result.train&&b.dataset.train===trainKey(result.train);b.setAttribute('aria-pressed',String(chosen));b.title=chosen?'Trajet conseillé ou choisi':'Voir la correspondance avec ce train'});
 $('metro-source').textContent='Horaires Ilévia téléchargés le '+localDate(metro.generatedAt)+' · du '+metro.from.split('-').reverse().join('/')+' au '+metro.to.split('-').reverse().join('/')+'.';
}
function situationNotes(t,day,now){
 const notes=alertsFor(sncfAlerts,[t],day,+now).filter(m=>m.trains.length);
 return notes.slice(0,3).map(m=>'<div class="train-alert"><strong>SNCF :</strong> '+escape(m.summary||m.reason||'Perturbation signalée')+(m.description&&m.description!==m.summary?'<br>'+escape(m.description.slice(0,280)):'')+'</div>').join('');
}
async function loadMetro(){
 if(!metroPromise)metroPromise=fetch(new URL('../data/metro.json',import.meta.url),{cache:'no-cache'}).then(async r=>{if(!r.ok)throw Error();const d=await r.json();if(!d.groups||!d.services)throw Error();metro=d;metroError=false;render();return d}).catch(()=>{metroError=true;metroPromise=null;render()});
 return metroPromise;
}
export function updateJourney(data,day){latest={data,day};if(!metro)loadMetro();try{render()}catch(error){console.error('Affichage correspondance :',error);$('journey-result').textContent='Le calcul de correspondance est temporairement indisponible. Utilisez Actualiser pour réessayer.';}}
async function refreshTraffic(){try{traffic=await fetchTraffic()}catch{traffic=null}drawTraffic();render();}
async function refreshAlerts(){try{sncfAlerts=await fetchAlerts()}catch(error){console.warn('Messages SNCF indisponibles :',error.message)}render();}
export function initJourney(){
 initRoad(render);
 document.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>{profile=b.dataset.profile;trainId='auto';save();render()});
 for(const [id,set] of [['walk-margin',v=>walk=v],['safety-margin',v=>safety=v],['station-access',v=>access=v]])$(id).onchange=()=>{let v=Number($(id).value);if(!Number.isFinite(v))v=5;set(Math.max(0,Math.min(30,v)));save();render()};
 document.querySelectorAll('[data-dir]').forEach(b=>b.onclick=()=>{mode=b.dataset.dir;trainId='auto';free=false;render()});
 $('all-trains-panel').addEventListener('toggle',()=>{if(!$('all-trains-panel').open)return;const target=document.querySelector('.day-train[aria-pressed=true]')||document.querySelector('.day-train:not(.past)');if(target)$('all-trains').scrollTop=Math.max(0,target.offsetTop-$('all-trains').offsetTop-4)});
 $('train-auto').onclick=()=>{mode='auto';trainId='auto';free=false;$('all-trains-panel').open=false;render()};
 $('refresh').addEventListener('click',()=>{loadMetro();refreshTraffic();refreshAlerts()});
 updateControls();drawTraffic();loadMetro();refreshTraffic();refreshAlerts();setInterval(()=>{if(!document.hidden){refreshTraffic();refreshAlerts()}},120000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshTraffic();refreshAlerts()}});
}
