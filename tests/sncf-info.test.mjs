import {test} from 'node:test';import assert from 'node:assert/strict';
import {readLive,applyLive,parseJourney} from '../js/realtime.mjs';
import {readAlerts,parseSituation,alertsFor,cleanText,activeOn} from '../js/alerts.mjs';
import {trainStatus} from '../js/journey-ui.mjs';
const day='2026-10-27',now=Date.parse('2026-10-27T06:10:00Z');
const call=(stop,inner)=>`<EstimatedCall><StopPointRef>FR:ScheduledStopPoint::${stop}</StopPointRef>${inner}</EstimatedCall>`;
const journey=(number,head,calls)=>`<EstimatedVehicleJourney><DataFrameRef>${day}</DataFrameRef><TrainNumberRef>${number}</TrainNumberRef>${head}<EstimatedCalls>${calls}</EstimatedCalls></EstimatedVehicleJourney>`;
const train={number:'844800',direction:'morning',departure:'07:13',arrival:'07:28',serviceDate:day};
const stream=text=>new Response(new ReadableStream({start(c){for(let i=0;i<text.length;i+=23)c.enqueue(new TextEncoder().encode(text.slice(i,i+23)));c.close()}}));
test('Retard à l’arrivée, référence de message et statut détaillé',()=>{
 const j=parseJourney(journey('844800','<SituationRef><SituationSimpleRef>SX-1</SituationSimpleRef></SituationRef>',call('87286146','<AimedDepartureTime>2026-10-27T07:13:00+01:00</AimedDepartureTime><ExpectedDepartureTime>2026-10-27T07:16:00+01:00</ExpectedDepartureTime><DepartureStatus>delayed</DepartureStatus>')+call('87286005','<AimedArrivalTime>2026-10-27T07:28:00+01:00</AimedArrivalTime><ExpectedArrivalTime>2026-10-27T07:38:00+01:00</ExpectedArrivalTime>')));
 const [t]=applyLive([train],day,{journeys:[j]});
 assert.equal(t.delay,3);assert.equal(t.arrivalDelay,10);assert.deepEqual(t.situations,['SX-1']);assert.equal(t.status,'delayed');
 assert.match(trainStatus(t).detail,/arrivée \+10 min/);
});
test('Suppression partielle : le train ne dessert plus Lille-Flandres',()=>{
 const j=parseJourney(journey('844800','',call('87286146','<AimedDepartureTime>2026-10-27T07:13:00+01:00</AimedDepartureTime>')+call('87286005','<AimedArrivalTime>2026-10-27T07:28:00+01:00</AimedArrivalTime><ArrivalStatus>cancelled</ArrivalStatus>')));
 const [t]=applyLive([train],day,{journeys:[j]});
 assert.equal(t.cancelled,true);assert.equal(t.partial,true);assert.equal(trainStatus(t).label,'Terminus modifié');
});
test('Train ajouté par la SNCF intégré aux trains du jour',async()=>{
 const xml='<Siri><ResponseTimestamp>2026-10-27T06:10:00Z</ResponseTimestamp>'+journey('849999','<ExtraJourney>true</ExtraJourney>',call('87286005','<AimedDepartureTime>2026-10-27T07:40:00+01:00</AimedDepartureTime><ExpectedDepartureTime>2026-10-27T07:40:00+01:00</ExpectedDepartureTime>')+call('87286146','<AimedArrivalTime>2026-10-27T07:55:00+01:00</AimedArrivalTime>'))+'</Siri>';
 const live=await readLive(stream(xml),now);const result=applyLive([train],day,live);
 assert.equal(result.length,2);const extra=result[1];
 assert.equal(extra.added,true);assert.equal(extra.direction,'evening');assert.equal(extra.departure,'07:40');assert.equal(extra.arrival,'07:55');
});
const sx=(id,inner)=>`<PtSituationElement><CreationTime>2026-10-26T10:00:00Z</CreationTime><SituationNumber>${id}</SituationNumber>${inner}</PtSituationElement>`;
const feed='<Siri><ResponseTimestamp>2026-10-27T06:09:00Z</ResponseTimestamp>'
 +sx('SX-1','<ValidityPeriod><StartTime>2026-10-27T05:00:00Z</StartTime><EndTime>2026-10-27T20:00:00Z</EndTime></ValidityPeriod><Severity>severe</Severity><Summary>Travaux entre Armentières et Lille</Summary><Description>Bus de substitution &amp; horaires modifiés&lt;br&gt;Prévoir 20 min</Description><Affects><StopPoints><AffectedStopPoint><StopPointRef>FR:StopPoint:87286146</StopPointRef></AffectedStopPoint></StopPoints></Affects>')
 +sx('SX-2','<ValidityPeriod><StartTime>2026-10-27T05:00:00Z</StartTime></ValidityPeriod><Summary>TGV Paris retardé</Summary><Affects><VehicleJourneys><AffectedVehicleJourney><DatedVehicleJourneyRef>7012</DatedVehicleJourneyRef></AffectedVehicleJourney></VehicleJourneys><StopPoints><AffectedStopPoint><StopPointRef>87286005</StopPointRef></AffectedStopPoint></StopPoints></Affects>')
 +sx('SX-3','<ValidityPeriod><StartTime>2026-10-20T05:00:00Z</StartTime><EndTime>2026-10-21T20:00:00Z</EndTime></ValidityPeriod><Summary>Ancien message Armentières</Summary>')
 +sx('SX-4','<Summary>Train 844800 supprimé (mouvement social)</Summary><Affects><VehicleJourneys><AffectedVehicleJourney><DatedVehicleJourneyRef>OCESN844800F</DatedVehicleJourneyRef></AffectedVehicleJourney></VehicleJourneys></Affects>')
 +'</Siri>';
test('Messages SNCF : lecture en streaming, filtrage gare/train et période de validité',async()=>{
 const alerts=await readAlerts(stream(feed),now);
 const list=alertsFor(alerts,[train],day,now);
 assert.deepEqual(list.map(m=>m.id),['SX-1','SX-4']);
 assert.equal(list[0].description,'Bus de substitution & horaires modifiés\nPrévoir 20 min');
 assert.deepEqual(list[1].trains,['844800']);
 await assert.rejects(readAlerts(stream(feed),now+16*60000),/périmés/);
 await assert.rejects(readAlerts(new Response('x',{status:500}),now),/indisponibles/);
});
test('Texte nettoyé sans HTML exécutable',()=>{
 assert.equal(cleanText('&lt;script&gt;alert(1)&lt;/script&gt;Voie <b>2</b>'),'alert(1) Voie 2');
 const s=parseSituation(sx('X','<ValidityPeriod><StartTime>2026-10-28T05:00:00Z</StartTime></ValidityPeriod><Summary>Demain</Summary>'));
 assert.equal(activeOn(s,day,now),false);assert.equal(activeOn(s,'2026-10-28',now),true);
});
test('Messages SNCF multilingues : seule la version française est affichée',()=>{
 const s=parseSituation(sx('L','<Summary xml:lang="EN">Signal failure near Lille</Summary><Summary xml:lang="FR">Panne de signalisation près de Lille</Summary><Description xml:lang="en">Delays expected.</Description><Description xml:lang="fr">Retards à prévoir.</Description><ReasonName xml:lang="EN">Signal failure</ReasonName><EquipmentReason>signalProblem</EquipmentReason>'));
 assert.equal(s.summary,'Panne de signalisation près de Lille');assert.equal(s.description,'Retards à prévoir.');assert.equal(s.reason,'Problème de signalisation');
 const english=parseSituation(sx('E','<Summary xml:lang="EN">Strike</Summary><PersonnelReason>industrialAction</PersonnelReason>'));
 assert.equal(english.summary,'');assert.equal(english.reason,'Mouvement social');
 const plain=parseSituation(sx('P','<Summary>Travaux en gare</Summary><MiscellaneousReason>someNewCode</MiscellaneousReason>'));
 assert.equal(plain.summary,'Travaux en gare');assert.equal(plain.reason,'Perturbation');
});
