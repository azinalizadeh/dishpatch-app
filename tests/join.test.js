import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.js';

const post = body => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
test('guest persistence, validation, duplicate races, capacity and private invalid-invite responses', async () => {
  const dir=mkdtempSync(path.join(tmpdir(),'dishpatch-join-')), database=path.join(dir,'test.sqlite');
  let server, base;
  const start=async()=>{ server=createApp({database}); await new Promise(r=>server.listen(0,'127.0.0.1',r)); base=`http://127.0.0.1:${server.address().port}`; };
  const stop=()=>new Promise(r=>server.close(r));
  await start();
  const db=new DatabaseSync(database);
  try {
    const created=await (await fetch(base+'/api/events',post({title:'Dinner',date:new Date(Date.now()+86400000).toISOString(),hostName:'Mina',location:'Home',slots:{main:1,side:0,salad:0,dessert:0,drinks:0}}))).json();
    const invite='/api/invites/'+created.invitePath.split('/').pop(), join=invite+'/join';
    const preview=await (await fetch(base+invite)).json();
    assert.equal(preview.event.guestCount,1); assert.equal(preview.event.hostName,'Mina'); assert.equal(preview.joined,false);
    assert.equal(preview.event.invite,undefined); assert.equal(preview.event.hostHash,undefined);
    for (const body of [{name:' '},{name:'x'.repeat(41)},{name:'Sam',needs:['Fish']},{name:'Sam',needs:'Vegan'},null]) assert.equal((await fetch(base+join,post(body))).status,400);
    assert.equal((await fetch(base+join,{...post({name:'Sam'}),headers:{Origin:'https://elsewhere.test'}})).status,403);
    assert.equal((await (await fetch(base+join,post({name:' mina '}))).json()).code,'NAME_TAKEN');
    const race=await Promise.all(['Sam','sam'].map(name=>fetch(base+join,post({name,needs:['Vegan','Nut-free']}))));
    assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
    const winner=race.find(r=>r.status===201), loser=await race.find(r=>r.status===409).json();
    assert.equal(loser.code,'NAME_TAKEN'); assert.match(loser.errors.name,/add an initial\?/);
    const cookie=winner.headers.get('set-cookie').split(';')[0], headers={cookie};
    assert.match(winner.headers.get('set-cookie'),/HttpOnly; SameSite=Lax/);
    const endpoint='/api/events/'+created.event.id;
    assert.equal((await fetch(base+endpoint)).status,404);
    const saved=await (await fetch(base+endpoint,{headers})).json();
    assert.equal(saved.participant.role,'guest'); assert.deepEqual(saved.participant.needs,['Vegan','Nut-free']); assert.equal(saved.invitePath,undefined);
    assert.equal((await (await fetch(base+invite,{headers})).json()).joined,true);
    assert.equal((await fetch(base+join,{...post({name:'Different'}),headers:{...post({}).headers,...headers}})).status,200);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM participants').get().n,2);
    await stop(); await start();
    assert.deepEqual((await (await fetch(base+endpoint,{headers})).json()).participant.needs,['Vegan','Nut-free']);
    const optional=await fetch(base+join,post({name:'No needs'})); assert.equal(optional.status,201);
    assert.equal(db.prepare("SELECT needs FROM participants WHERE name='No needs'").get().needs,'[]');
    const insert=db.prepare("INSERT INTO participants VALUES (?, ?, ?, ?, '[]', 'guest')");
    for(let i=3;i<99;i++) insert.run(`guest-${i}`,created.event.id,`Guest ${i}`,`guest ${i}`);
    const last=await Promise.all(['Last A','Last B'].map(name=>fetch(base+join,post({name}))));
    assert.deepEqual(last.map(r=>r.status).sort(),[201,409]);
    const full=await last.find(r=>r.status===409).json(); assert.equal(full.code,'EVENT_FULL'); assert.match(full.message,/100 people/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM participants').get().n,100);
    const invalid=await (await fetch(base+'/api/invites/wrong')).json(); assert.equal(invalid.code,'INVITE_INVALID');
    for(const value of ['wrong','x'.repeat(43),created.hostPath.split('/').pop()]) {
      for(const suffix of ['', '/join']) {
        const res=await fetch(base+'/api/invites/'+value+suffix,suffix?post({name:'New'}):undefined);
        assert.equal(res.status,404); assert.deepEqual(await res.json(),invalid);
      }
    }
    db.prepare('UPDATE events SET invite=?').run('r'.repeat(43));
    assert.deepEqual(await (await fetch(base+invite,{headers})).json(),invalid);
    assert.equal((await fetch(base+endpoint,{headers})).status,200);
    db.prepare('UPDATE events SET date=?').run(new Date(Date.now()-15*86400000).toISOString());
    for(const suffix of ['', '/join']) {
      const res=await fetch(base+'/api/invites/'+'r'.repeat(43)+suffix,suffix?post({name:'New'}):undefined);
      assert.equal(res.status,404); assert.deepEqual(await res.json(),invalid);
    }
  } finally { db.close(); await stop(); rmSync(dir,{recursive:true,force:true}); }
});

test('Feature 1 databases retain their host sessions and reserve host names', async () => {
  const dir=mkdtempSync(path.join(tmpdir(),'dishpatch-migrate-')), database=path.join(dir,'test.sqlite');
  const db=new DatabaseSync(database);
  db.exec(`CREATE TABLE events (id TEXT PRIMARY KEY,title TEXT,date TEXT,location TEXT,hostName TEXT,invite TEXT UNIQUE,hostHash TEXT UNIQUE);
    CREATE TABLE sessions (hash TEXT PRIMARY KEY,eventId TEXT REFERENCES events(id));`);
  db.prepare('INSERT INTO events VALUES (?,?,?,?,?,?,?)').run('old','Old board',new Date(Date.now()+86400000).toISOString(),'Home','Mina','i'.repeat(43),'host');
  db.prepare('INSERT INTO sessions VALUES (?,?)').run('existing-session','old'); db.close();
  const server=createApp({database});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const migrated=new DatabaseSync(database);
    assert.equal(migrated.prepare('SELECT p.name,p.role FROM sessions s JOIN participants p ON p.id=s.participantId').get().role,'host');
    assert.equal(migrated.prepare('SELECT COUNT(*) AS n FROM participants').get().n,1);
    migrated.close();
  } finally { await new Promise(r=>server.close(r)); rmSync(dir,{recursive:true,force:true}); }
});
