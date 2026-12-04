import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import vm from 'node:vm';
test('Un seul parcours complet, sans listes de trains ni métros',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/id="journey-panel"/);assert.doesNotMatch(html,/id="train-list"|id="metro-list"|id="morning"|id="evening"/);
 assert.match(html,/Richard · M2/);assert.match(html,/Louis · M1/);
});
test('Sens automatique par défaut, choix libre limité au panneau « Choisir un autre train »',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.doesNotMatch(html, /data-mode=|<select|id="journey-train"/);
 const panel=html.slice(html.indexOf('<details id="all-trains-panel"'),html.indexOf('</details>',html.indexOf('<details id="all-trains-panel"')));
 assert.equal((html.match(/data-dir=/g)||[]).length,3);assert.equal((panel.match(/data-dir=/g)||[]).length,3);
 assert.match(html,/id="road-filter" checked/);assert.match(html,/id="sncf-info"/);
 const ui=await readFile(new URL('../js/journey-ui.mjs',import.meta.url),'utf8');
 assert.match(ui,/let mode='auto';let trainId='auto';let free=false/);
 assert.doesNotMatch(ui,/\$\('journey-train'\)/);
});
