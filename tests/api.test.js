import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../apps/api/server.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const input = () => ({title:'Friendsgiving', date:new Date(Date.now()+86400000).toISOString(), hostName:'Mina', location:'Home', slots:{main:3,side:3,salad:2,dessert:2,drinks:2}});
const start = async database => { const server=createApp({database}); await new Promise(r=>server.listen(0,'127.0.0.1',r)); return {server,base:`http://127.0.0.1:${server.address().port}`}; };
const stop = server => new Promise(r=>server.close(r));
const post = body => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
test('creation, durable storage, private session exchange and authorization', async () => {
  const dir=mkdtempSync(path.join(tmpdir(),'dishpatch-test-')); const database=path.join(dir,'test.sqlite');
  let app=await start(database);
  try {
    const response=await fetch(app.base+'/api/events',post(input())); assert.equal(response.status,201);
    const cookie=response.headers.get('set-cookie').split(';')[0]; assert.match(response.headers.get('set-cookie'),/HttpOnly; SameSite=Lax/);
    const created=await response.json(); assert.notEqual(created.hostPath,created.invitePath);
    const endpoint='/api/events/'+created.event.id;
    assert.equal((await fetch(app.base+endpoint)).status,404);
    const saved=await (await fetch(app.base+endpoint,{headers:{cookie}})).json();
    assert.equal(saved.event.slots.main,3); assert.equal(saved.hostPath,undefined); assert.equal(saved.event.hostHash,undefined);
    await stop(app.server); app=await start(database);
    assert.equal((await fetch(app.base+endpoint,{headers:{cookie}})).status,200);
    const exchange=await fetch(app.base+'/api/host-links/'+created.hostPath.split('/').pop()+'/session',post({}));
    assert.equal(exchange.status,200); assert.equal((await exchange.json()).eventId,created.event.id);
    assert.equal((await fetch(app.base+'/api/host-links/'+'x'.repeat(43)+'/session',post({}))).status,404);
    assert.equal((await fetch(app.base+endpoint,{headers:{cookie:exchange.headers.get('set-cookie').split(';')[0]}})).status,200);
  } finally { await stop(app.server); rmSync(dir,{recursive:true,force:true}); }
});
test('validation, slot limits, rate limit, same-origin enforcement', async () => {
  const {server,base}=await start(':memory:');
  try {
    for (const change of [{title:' '},{date:'2020-01-01'},{hostName:''},{slots:{main:0,side:0,salad:0,dessert:0,drinks:0}},{slots:{main:12,side:12,salad:12,dessert:12,drinks:12}},{slots:{main:13,side:0,salad:0,dessert:0,drinks:0}}]) assert.equal((await fetch(base+'/api/events',post({...input(),...change}))).status,400);
    assert.equal((await fetch(base+'/api/events',{...post(input()),headers:{'Content-Type':'application/json',Origin:'https://elsewhere.test'}})).status,403);
    for(let i=0;i<5;i++) assert.equal((await fetch(base+'/api/events',post(input()))).status,201);
    const limited=await fetch(base+'/api/events',post(input())); assert.equal(limited.status,429); assert.ok(limited.headers.get('retry-after'));
  } finally { await stop(server); }
});
