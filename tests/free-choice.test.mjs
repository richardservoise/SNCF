import {test} from 'node:test';import assert from 'node:assert/strict';
import {planJourney} from '../js/journeys.mjs';import {dayTrains,trainKey} from '../js/train-times.mjs';
const day='2026-10-27',at=t=>new Date(day+'T'+t+':00+01:00'),sec=t=>{const[h,m]=t.split(':').map(Number);return h*3600+m*60};
const row=(id,dep,arr,dir='CH Dron')=>[id,'s',sec(dep),sec(arr),dir];
const metro={from:day,to:'2027-01-01',services:{s:['20261027']},groups:{'M2-out':[row('a','07:34','07:38'),row('b','09:40','09:44')],'M2-back':[row('d','12:01','12:05','Saint-Philibert'),row('e','16:59','17:03','Saint-Philibert')]}};
const trains=[{number:'m1',direction:'morning',departure:'07:13',arrival:'07:28',serviceDate:day},{number:'m2',direction:'morning',departure:'09:13',arrival:'09:28',serviceDate:day},{number:'m3',direction:'morning',departure:'10:13',arrival:'10:28',serviceDate:day},{number:'e1',direction:'evening',departure:'17:13',arrival:'17:27',serviceDate:day},{number:'next',direction:'morning',departure:'07:13',arrival:'07:28',serviceDate:'2026-10-28'}];
const key=n=>trainKey(trains.find(t=>t.number===n));
test('Liste complète : trains passés et supprimés inclus, lendemain exclu',()=>{
 const all=dayTrains(trains.map(t=>t.number==='m2'?{...t,cancelled:true}:t),day,{direction:'morning'});
 assert.deepEqual(all.map(t=>t.number),['m1','m2','m3']);
});
test('Choix libre : un train déjà parti reste calculable avec son métro',()=>{
 const p=planJourney({trains,metro,day,now:at('08:30'),trainId:key('m1'),free:true});
 assert.equal(p.error,null);assert.equal(p.train.number,'m1');assert.equal(p.metro.id,'a');assert.equal(p.past,true);
 const strict=planJourney({trains,metro,day,now:at('08:30'),trainId:key('m1')});
 assert.notEqual(strict.metro?.id,'a');
});
test('Choix libre du retour le matin : sens forcé, métro calculé avant le train',()=>{
 const p=planJourney({trains,metro,day,mode:'back',now:at('07:00'),trainId:key('e1'),free:true});
 assert.equal(p.leg,'back');assert.equal(p.error,null);assert.equal(p.metro.id,'e');
});
test('Géolocalisation optionnelle : filtre seulement quand elle est active et hors choix libre',()=>{
 const road=20*60;
 assert.equal(planJourney({trains,metro,day,now:at('07:00'),originAccess:road}).train.number,'m2');
 assert.equal(planJourney({trains,metro,day,now:at('07:00'),originAccess:0}).train.number,'m1');
 assert.equal(planJourney({trains,metro,day,now:at('07:00'),originAccess:road,trainId:key('m1')}).error,'missed-connection');
 const free=planJourney({trains,metro,day,now:at('07:00'),originAccess:road,trainId:key('m1'),free:true});
 assert.equal(free.error,null);assert.equal(free.roadLate,true);assert.equal(free.metro.id,'a');
});
test('Train choisi supprimé : alternative proposée',()=>{
 const data=trains.map(t=>t.number==='m2'?{...t,cancelled:true}:t);
 const p=planJourney({trains:data,metro,day,now:at('07:00'),trainId:key('m2'),free:true});
 assert.equal(p.error,'train-cancelled');assert.equal(p.alternative.number,'m3');
});
const back={from:day,to:'2027-01-01',services:{s:['20261027']},groups:{'M2-out':[],'M2-back':[row('k1','16:50','16:54','Saint-Philibert'),row('k2','16:58','17:02','Saint-Philibert'),row('k3','17:06','17:10','Saint-Philibert')]}};
const evening=[{number:'r1',direction:'evening',departure:'17:13',arrival:'17:27',serviceDate:day}];
test('Retour : un retard annoncé ne fait jamais partir plus tard',()=>{
 const late=evening.map(t=>({...t,realtime:true,delay:10,expectedDeparture:day+'T17:23:00+01:00'}));
 const p=planJourney({trains:late,metro:back,day,now:at('16:40')});
 assert.equal(p.metro.id,'k2');assert.equal(p.slack,6);
 const early=evening.map(t=>({...t,realtime:true,delay:-3,expectedDeparture:day+'T17:10:00+01:00'}));
 assert.equal(planJourney({trains:early,metro:back,day,now:at('16:40')}).metro.id,'k1');
});
test('Retour : marge métro renforcée en cas d’incident Ilévia',()=>{
 const p=planJourney({trains:evening,metro:back,day,now:at('16:40'),metroBuffer:5});
 assert.equal(p.metro.id,'k1');assert.equal(p.metroBuffer,5);assert.equal(p.slack,14);
});
