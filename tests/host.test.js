import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.js';

test('host-only controls: lock, slots, claim removal, rotation, limits, persistence and deletion',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'dishpatch-host-')),database=path.join(dir,'test.sqlite');
  let server,base;
  const start=async()=>{server=createApp({database});await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}`;};
  await start();
  const request=(url,method='GET',body,cookie,headers={})=>fetch(base+url,{method,headers:{'Content-Type':'application/json',...(cookie?{cookie}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  try {
    const create=await request('/api/events','POST',{title:'Host dinner',date:'2035-01-01T18:00:00Z',hostName:'Mina',slots:{main:2,side:0,salad:0,dessert:0,drinks:0}});
    const board=await create.json(),host=create.headers.get('set-cookie').split(';')[0],endpoint='/api/events/'+board.event.id;
    const join=await request('/api/invites/'+board.invitePath.split('/').pop()+'/join','POST',{name:'Priya',needs:['Vegan']});
    const guest=join.headers.get('set-cookie').split(';')[0];
    const snapshot=()=>request(endpoint,'GET',undefined,host).then(r=>r.json());
    const initial=await snapshot(),claim=endpoint+'/slots/'+initial.slots[0].id+'/claim';
    assert.equal(initial.event.locked,false);
    for (const [url,method,body] of [[endpoint,'PATCH',{locked:true}],[endpoint+'/slots','POST',{category:'main'}],[endpoint+'/slots','DELETE',{category:'main'}],[endpoint+'/invite/rotate','POST',{}],[endpoint,'DELETE',{title:'Host dinner'}]]) {
      const denied=await request(url,method,body,guest);assert.equal(denied.status,403);assert.equal((await denied.json()).code,'HOST_ONLY');
      assert.equal((await request(url,method,body)).status,404);
    }
    assert.equal((await request(endpoint,'PATCH',{locked:true},host,{Origin:'https://other.test'})).status,403);
    assert.equal((await request(endpoint,'PATCH',{locked:'true'},host)).status,400);
    assert.equal((await request(claim,'POST',{dish:'Lentils',tags:['Vegan']},guest)).status,200);
    const occupied=await request(endpoint+'/slots/'+initial.slots[0].id,'DELETE',undefined,host);
    assert.equal(occupied.status,409);assert.equal((await occupied.json()).code,'SLOT_CLAIMED');
    assert.equal((await request(endpoint,'PATCH',{locked:true},host)).status,200);
    assert.equal((await snapshot()).event.locked,true);
    for (const [url,method,body,cookie] of [[claim,'DELETE',undefined,guest],[claim,'DELETE',undefined,host],[endpoint+'/slots/'+initial.slots[1].id+'/claim','POST',{dish:'Soup'},guest],[endpoint+'/slots','POST',{category:'side'},host]]) {
      const locked=await request(url,method,body,cookie);assert.equal(locked.status,423);assert.equal((await locked.json()).code,'BOARD_LOCKED');
    }
    await new Promise(r=>server.close(r));await start();
    assert.equal((await snapshot()).event.locked,true);
    await request(endpoint,'PATCH',{locked:false},host);
    assert.equal((await request(claim,'DELETE',undefined,host)).status,200);
    assert.equal((await snapshot()).slots[0].claim,null);
    assert.equal((await request(endpoint+'/slots','DELETE',{category:'main'},host)).status,200);
    const minimum=await request(endpoint+'/slots','DELETE',{category:'main'},host);assert.equal((await minimum.json()).code,'SLOT_MINIMUM');
    const added=await Promise.all(Array.from({length:15},()=>request(endpoint+'/slots','POST',{category:'main'},host)));
    assert.equal(added.filter(r=>r.status===200).length,11);assert.equal((await snapshot()).slots.length,12);
    for (const category of ['side','salad','drinks']) for (let i=0;i<12;i++) await request(endpoint+'/slots','POST',{category},host);
    assert.equal((await snapshot()).slots.length,40);
    const over=await request(endpoint+'/slots','POST',{category:'dessert'},host);assert.equal(over.status,409);assert.equal((await over.json()).code,'SLOT_LIMIT');
    const rotated=await (await request(endpoint+'/invite/rotate','POST',{},host)).json();assert.notEqual(rotated.invitePath,board.invitePath);
    for (const invite of [board.invitePath, '/e/bad-token']) {
      const response=await request('/api/invites/'+invite.split('/').pop());assert.equal(response.status,404);assert.equal((await response.json()).code,'INVITE_INVALID');
    }
    assert.equal((await request('/api/invites/'+rotated.invitePath.split('/').pop())).status,200);
    assert.equal((await request(endpoint,'GET',undefined,guest)).status,200);
    const exchange=await request('/api/host-links/'+board.hostPath.split('/').pop()+'/session','POST',{});
    assert.equal(exchange.status,200);
    assert.equal((await request(endpoint,'PATCH',{locked:false},exchange.headers.get('set-cookie').split(';')[0])).status,200);
    const bad=await request('/api/host-links/'+'x'.repeat(43)+'/session','POST',{});
    assert.equal(bad.status,404);assert.deepEqual(await bad.json(),await (await request('/api/events/missing')).json());
    assert.equal((await request(endpoint,'DELETE',{title:'host dinner'},host)).status,400);
    assert.equal((await request(claim,'POST',{dish:'Final dish'},guest)).status,200);
    assert.equal((await request(endpoint,'DELETE',{title:'Host dinner'},host)).status,204);
    for (const cookie of [host,guest]) assert.equal((await request(endpoint,'GET',undefined,cookie)).status,404);
    const db=new DatabaseSync(database);
    for (const table of ['events','slots','claims','participants','sessions','board_events','board_cursors']) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,0,table);
    db.close();
  } finally {await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});}
});
