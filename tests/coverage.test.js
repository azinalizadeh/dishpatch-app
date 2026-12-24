import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCoverage, coverageHint } from '../packages/shared/coverage.js';

const participants=[{needs:['Vegan','Vegetarian','Dairy-free']},{needs:['Vegan']},{needs:['Nut-free']}];
const dish=(category,tags)=>({category,claim:{tags}});
test('coverage counts each dish once, inherits vegan tags, and requires a main plus another dish',()=>{
  const slots=[dish('side',['Vegan','Vegetarian','Dairy-free'])];
  let rows=computeCoverage(participants,slots);
  assert.equal(rows[0].need,'Nut-free');
  const vegan=rows.find(r=>r.need==='Vegan');
  assert.deepEqual([vegan.guests,vegan.dishes,vegan.status,vegan.message],[2,1,'thin','No vegan main yet']);
  assert.equal(rows.find(r=>r.need==='Vegetarian').dishes,1);
  assert.equal(rows.find(r=>r.need==='Dairy-free').dishes,1);
  slots.push(dish('main',['Vegan']));
  rows=computeCoverage(participants,slots);
  assert.equal(rows.find(r=>r.need==='Vegan').status,'ok');
  assert.equal(computeCoverage(participants,[slots[1]]).find(r=>r.need==='Vegan').status,'thin');
  assert.equal(computeCoverage(participants,[])[0].need,'Vegan');
});
test('hints target the highest priority gap, and thin needs without mains only hint on mains',()=>{
  let rows=computeCoverage([{needs:['Vegan']}],[]);
  for(const category of ['main','side','salad','dessert','drinks']) assert.equal(coverageHint(rows,category),'Vegan would help');
  rows=computeCoverage([{needs:['Vegan']}],[dish('side',['Vegan'])]);
  assert.equal(coverageHint(rows,'main'),'Vegan would help');
  assert.equal(coverageHint(rows,'side'),'');
  assert.equal(coverageHint(computeCoverage([{needs:['Vegan']}],[dish('main',['Vegan']),dish('side',['Vegan'])]),'main'),'');
  assert.deepEqual(computeCoverage([{needs:[]}],[dish('main',['Vegan'])]),[]);
});
