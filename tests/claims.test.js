import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../apps/api/server.js';

test('claims: 50-way race, capacity, validation, authorization, ownership and durable events',async()=>{
  const server=createApp({database:':memory:'});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;
  const request=(url,method='GET',body,cookie,extra={})=>fetch(base+url,{method,headers:{'Content-Type':'application/json',...(cookie?{cookie}:{}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
  try {
    const create=()=>request('/api/events','POST',{title:'Race dinner',date:'2035-01-01T18:00:00Z',hostName:'Mina',slots:{main:6,side:0,salad:0,dessert:0,drinks:0}});
    const created=await create(),host=created.headers.get('set-cookie').split(';')[0],board=await created.json();
    const endpoint='/api/events/'+board.event.id;
    const cookies=await Promise.all(Array.from({length:50},async(_,i)=>{
      const joined=await request('/api/invites/'+board.invitePath.split('/').pop()+'/join','POST',{name:'Guest '+i});
      assert.equal(joined.status,201); return joined.headers.get('set-cookie').split(';')[0];
    }));
    const snapshot=()=>request(endpoint,'GET',undefined,host).then(r=>r.json());
    const initial=await snapshot(),slots=initial.slots,claim=i=>`${endpoint}/slots/${slots[i].id}/claim`;
    assert.equal((await request(claim(0),'POST',{dish:'Soup'})).status,404);
    for (const body of [{dish:' '},{dish:'x'.repeat(61)},{dish:'Soup',tags:['Fish']},{dish:'Soup',tags:'Vegan'},null]) assert.equal((await request(claim(0),'POST',body,cookies[0])).status,400);
    const raced=await Promise.all(cookies.map((cookie,i)=>request(claim(0),'POST',{dish:'Dish '+i,tags:['Vegan']},cookie)));
    assert.equal(raced.filter(r=>r.status===200).length,1);
    assert.equal(raced.filter(r=>r.status===409).length,49);
    const winner=raced.findIndex(r=>r.status===200);
    for (const response of raced.filter(r=>r.status===409)) {
      const error=await response.json(); assert.equal(error.code,'SLOT_TAKEN'); assert.match(error.message,/just claimed this slot/);
      assert.equal(error.slot.claim.dish,'Dish '+winner);
    }
    const afterRace=await snapshot();
    assert.equal(afterRace.slots.filter(s=>s.claim).length,1);
    assert.equal(afterRace.seq,initial.seq+1);
    const other=cookies[(winner+1)%50];
    for (const cookie of [other,host]) {
      const denied=await request(claim(0),'DELETE',undefined,cookie);
      assert.equal(denied.status,403); assert.equal((await denied.json()).code,'NOT_OWNER');
    }
    assert.equal((await request(claim(0),'DELETE',undefined,cookies[winner],{Origin:'https://other.test'})).status,403);
    assert.equal((await snapshot()).seq,afterRace.seq);
    const otherBoard=await (await create()).json();
    assert.equal((await request(`/api/events/${otherBoard.event.id}/slots/${slots[0].id}/claim`,'POST',{dish:'Wrong board'},cookies[winner])).status,404);
    const limitRace=await Promise.all([1,2,3,4,5].map(i=>request(claim(i),'POST',{dish:'  Soup  ',tags:['Vegan','Vegan']},cookies[winner])));
    assert.equal(limitRace.filter(r=>r.status===200).length,2);
    for (const response of limitRace.filter(r=>r.status!==200)) { assert.equal(response.status,409); assert.equal((await response.json()).code,'CLAIM_LIMIT'); }
    const full=await snapshot(); assert.equal(full.slots.filter(s=>s.claim).length,3);
    for (const slot of full.slots.slice(1).filter(s=>s.claim)) {assert.equal(slot.claim.dish,'Soup');assert.deepEqual(slot.claim.tags,['Vegan']);}
    const released=await request(claim(0),'DELETE',undefined,cookies[winner]); assert.equal(released.status,200); assert.equal((await released.json()).slot.claim,null);
    assert.equal((await request(claim(0),'POST',{dish:'New dish'},other)).status,200);
    assert.equal((await request(claim(0),'DELETE',undefined,cookies[winner])).status,403);
    assert.equal((await snapshot()).slots[0].claim.dish,'New dish');
  } finally {await new Promise(r=>server.close(r));}
});
