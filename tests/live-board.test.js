import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.js';

const post=body=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
async function stream(url,cookie,headers={}) {
  const controller=new AbortController();
  const response=await fetch(url,{headers:{cookie,...headers},signal:controller.signal});
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type'),/text\/event-stream/);
  const reader=response.body.getReader(),decoder=new TextDecoder(); let buffer='';
  async function next(type) {
    const timeout=setTimeout(()=>controller.abort(),5000);
    try {
      while(true) {
        const end=buffer.indexOf('\n\n');
        if(end>=0) {
          const block=buffer.slice(0,end); buffer=buffer.slice(end+2);
          const event=Object.fromEntries(block.split('\n').map(line=>[line.slice(0,line.indexOf(':')),line.slice(line.indexOf(':')+1).trim()]));
          if(event.event===type) return {...event,data:JSON.parse(event.data)};
        } else { const chunk=await reader.read(); if(chunk.done) throw Error('Stream ended before '+type); buffer+=decoder.decode(chunk.value,{stream:true}); }
      }
    } finally { clearTimeout(timeout); }
  }
  return {next,close:()=>controller.abort()};
}

test('live snapshots, authentication, ordered replay, retained-gap resync, restart and presence',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'dishpatch-live-')), database=path.join(dir,'test.sqlite');
  let server,base; const connections=[];
  const start=async()=>{server=createApp({database});await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}`;};
  const stop=()=>new Promise(r=>server.close(r));
  await start(); const db=new DatabaseSync(database); db.exec('PRAGMA foreign_keys=ON');
  try {
    const response=await fetch(base+'/api/events',post({title:'Live dinner',date:new Date(Date.now()+86400000).toISOString(),hostName:'Mina',slots:{main:2,side:1,salad:0,dessert:0,drinks:0}}));
    const created=await response.json(),cookie=response.headers.get('set-cookie').split(';')[0],endpoint='/api/events/'+created.event.id;
    const snapshot=()=>fetch(base+endpoint,{headers:{cookie}}).then(r=>r.json());
    const open=async(since,headers)=>{const s=await stream(base+endpoint+'/stream?since='+since,cookie,headers);connections.push(s);return s;};
    const initial=await snapshot(); assert.equal(initial.slots.length,3); assert.equal(initial.participants.length,1); assert.equal(initial.slots[0].claim,null);
    db.exec('BEGIN');
    db.prepare('INSERT INTO claims VALUES (?,?,?,?)').run(initial.slots[0].id,initial.participant.id,'Rolled back','[]');
    db.exec('ROLLBACK');
    assert.equal((await snapshot()).seq,initial.seq);
    assert.equal((await snapshot()).slots[0].claim,null);
    assert.equal((await fetch(base+endpoint+'/stream?since=0')).status,404);
    assert.equal((await fetch(base+'/api/events/missing/stream?since=0',{headers:{cookie}})).status,404);
    const a=await open(initial.seq); await a.next('ready'); assert.equal((await a.next('presence')).data.count,1);
    const b=await open(initial.seq); await b.next('ready'); assert.equal((await a.next('presence')).data.count,2); assert.equal((await b.next('presence')).data.count,2);
    const joined=await fetch(base+'/api/invites/'+created.invitePath.split('/').pop()+'/join',post({name:'Priya',needs:['Vegan']}));
    assert.equal(joined.status,201);
    const joinEvent=await a.next('participant.joined'); assert.equal(joinEvent.data.name,'Priya'); assert.equal(Number(joinEvent.id),initial.seq+1);
    assert.deepEqual((await b.next('participant.joined')).data,joinEvent.data);
    const guestCookie=joined.headers.get('set-cookie').split(';')[0];
    const guest=await (await fetch(base+endpoint,{headers:{cookie:guestCookie}})).json();
    assert.equal(guest.invitePath,undefined); assert.equal(guest.participant.id,joinEvent.data.id);
    // Claim fixtures exercise the F3 read model without adding an F4 mutation API.
    db.prepare('INSERT INTO claims VALUES (?,?,?,?)').run(initial.slots[0].id,joinEvent.data.id,'Green beans','["Vegan"]');
    const claimed=await a.next('slot.claimed'); assert.equal(claimed.data.claim.dish,'Green beans');
    assert.equal((await snapshot()).slots[0].claim.dish,'Green beans');
    b.close(); assert.equal((await a.next('presence')).data.count,1);
    a.close();
    db.prepare('DELETE FROM claims WHERE slotId=?').run(initial.slots[0].id);
    db.prepare('UPDATE events SET title=? WHERE id=?').run('Updated dinner',created.event.id);
    // Last-Event-ID must win over the original URL cursor on native retries.
    const resumed=await open(0,{'Last-Event-ID':claimed.id});
    assert.equal(Number((await resumed.next('slot.released')).id),Number(claimed.id)+1);
    assert.equal((await resumed.next('event.updated')).data.title,'Updated dinner');
    await resumed.next('ready'); resumed.close();
    const beforeRestart=await snapshot(); await stop(); await start();
    assert.equal((await snapshot()).seq,beforeRestart.seq);
    const durable=await open(Number(claimed.id)); await durable.next('slot.released'); await durable.next('event.updated'); await durable.next('ready'); durable.close();
    for(let i=0;i<502;i++) db.prepare('UPDATE events SET title=? WHERE id=?').run('Dinner '+i,created.event.id);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM board_events WHERE eventId=?').get(created.event.id).n,500);
    const stale=await open(beforeRestart.seq); await stale.next('resync'); stale.close();
    const fresh=await snapshot(),current=await open(fresh.seq); await current.next('ready');
    const wrong=await open(fresh.seq+100); await wrong.next('resync'); wrong.close();
    db.prepare('DELETE FROM sessions WHERE eventId=?').run(created.event.id);
    await current.next('event.deleted'); current.close();
    assert.equal((await fetch(base+endpoint+'/stream?since=0',{headers:{cookie}})).status,404);
    db.prepare('DELETE FROM events WHERE id=?').run(created.event.id);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM board_events').get().n,0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM board_cursors').get().n,0);
  } finally { connections.forEach(s=>s.close()); db.close(); await stop(); rmSync(dir,{recursive:true,force:true}); }
});
