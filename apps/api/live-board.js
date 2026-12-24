// Durable, per-board cursors. Triggers keep the read model and its event log in
// the same transaction, including when future features change slots or claims.
export function createLiveBoard(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS claims (
      slotId TEXT PRIMARY KEY REFERENCES slots(id) ON DELETE CASCADE,
      participantId TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      dish TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE IF NOT EXISTS board_cursors (
      eventId TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE, seq INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO board_cursors(eventId) SELECT id FROM events;
    CREATE TABLE IF NOT EXISTS board_events (
      eventId TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY(eventId,seq));
    CREATE TRIGGER IF NOT EXISTS board_created AFTER INSERT ON events BEGIN
      INSERT INTO board_cursors(eventId) VALUES (NEW.id);
    END;
  `);
  const journal = (eventId, type, payload) => `
    UPDATE board_cursors SET seq=seq+1 WHERE eventId=${eventId};
    INSERT INTO board_events SELECT eventId,seq,'${type}',${payload} FROM board_cursors WHERE eventId=${eventId};
    DELETE FROM board_events WHERE eventId=${eventId} AND seq <= (SELECT seq-500 FROM board_cursors WHERE eventId=${eventId});`;
  for (const action of ['INSERT','UPDATE','DELETE']) {
    const row=action==='DELETE'?'OLD':'NEW';
    const participant=action==='DELETE' ? `json_object('id',${row}.id)` : `json_object('id',NEW.id,'name',NEW.name,'needs',json(NEW.needs),'role',NEW.role)`;
    db.exec(`CREATE TRIGGER IF NOT EXISTS participant_${action.toLowerCase()} AFTER ${action} ON participants BEGIN
      ${journal(`${row}.eventId`, `participant.${action==='INSERT'?'joined':action==='UPDATE'?'updated':'removed'}`, participant)} END;`);
    const slot=action==='DELETE'?`json_object('id',OLD.id)`:`json_object('id',NEW.id,'category',NEW.category,'claim',NULL)`;
    db.exec(`CREATE TRIGGER IF NOT EXISTS slot_${action.toLowerCase()} AFTER ${action} ON slots BEGIN
      ${journal(`${row}.eventId`, `slot.${action==='DELETE'?'removed':'updated'}`, slot)} END;`);
    const claim=action==='DELETE' ? 'NULL' : `json_object('participantId',NEW.participantId,'dish',NEW.dish,'tags',json(NEW.tags))`;
    db.exec(`CREATE TRIGGER IF NOT EXISTS claim_${action.toLowerCase()} AFTER ${action} ON claims BEGIN
      ${journal(`(SELECT eventId FROM slots WHERE id=${row}.slotId)`, `slot.${action==='DELETE'?'released':'claimed'}`, `json_object('id',${row}.slotId,'category',(SELECT category FROM slots WHERE id=${row}.slotId),'claim',${claim})`)} END;`);
  }
  db.exec(`CREATE TRIGGER IF NOT EXISTS board_updated AFTER UPDATE OF title,date,location,hostName ON events BEGIN
    ${journal('NEW.id','event.updated',"json_object('title',NEW.title,'date',NEW.date,'location',NEW.location,'hostName',NEW.hostName)")} END;`);

  db.exec(`CREATE TRIGGER IF NOT EXISTS board_lock_updated AFTER UPDATE OF locked ON events BEGIN
    ${journal('NEW.id','event.updated',"json_object('locked',json(CASE WHEN NEW.locked THEN 'true' ELSE 'false' END))")} END;`);

  const cursor=id=>db.prepare('SELECT seq FROM board_cursors WHERE eventId=?').get(id)?.seq;
  const clients=new Map();
  function write(client,type,data,seq) {
    if (client.res.destroyed) return;
    if (!client.res.write(`${seq===undefined?'':`id: ${seq}\n`}event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)) client.res.destroy();
  }
  function presence(id) {
    const group=clients.get(id);
    if (group) for (const client of group) write(client,'presence',{count:group.size});
  }
  function replay(client) {
    const current=cursor(client.id);
    if (current===undefined || !client.authorized() || !db.prepare('SELECT id FROM events WHERE id=? AND date>=?').get(client.id,new Date(Date.now()-14*86400000).toISOString())) {
      write(client,'event.deleted',{}); client.res.end(); return false;
    }
    const rows=db.prepare('SELECT seq,type,payload FROM board_events WHERE eventId=? AND seq>? ORDER BY seq').all(client.id,client.seq);
    if (!Number.isSafeInteger(client.seq) || client.seq<0 || client.seq>current || (client.seq<current && (rows[0]?.seq!==client.seq+1 || rows.at(-1)?.seq!==current))) {
      write(client,'resync',{}); client.res.end(); return false;
    }
    for (const row of rows) { write(client,row.type,JSON.parse(row.payload),row.seq); client.seq=row.seq; }
    return true;
  }
  const pump=setInterval(()=>{ for (const group of clients.values()) for (const client of group) replay(client); },100);
  const heartbeat=setInterval(()=>{ for (const id of clients.keys()) presence(id); },4000);
  pump.unref(); heartbeat.unref();
  return {
    snapshot(id) {
      return {
        seq:cursor(id),
        participants:db.prepare('SELECT id,name,needs,role FROM participants WHERE eventId=? ORDER BY rowid').all(id).map(p=>({...p,needs:JSON.parse(p.needs)})),
        slots:db.prepare('SELECT s.id,s.category,c.participantId,c.dish,c.tags FROM slots s LEFT JOIN claims c ON c.slotId=s.id WHERE s.eventId=? ORDER BY s.rowid').all(id).map(s=>({id:s.id,category:s.category,claim:s.participantId?{participantId:s.participantId,dish:s.dish,tags:JSON.parse(s.tags)}:null}))
      };
    },
    connect(req,res,id,authorized,url) {
      const raw=req.headers['last-event-id'] ?? url.searchParams.get('since');
      const client={id,res,authorized,seq:raw!==null && /^\d+$/.test(raw)?Number(raw):NaN};
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
      res.write('retry: 3000\n\n');
      // No await between replay and subscription: mutations cannot slip through.
      if (!replay(client)) return;
      if (!clients.has(id)) clients.set(id,new Set());
      clients.get(id).add(client);
      res.on('close',()=>{ const group=clients.get(id); group?.delete(client); if (!group?.size) clients.delete(id); else presence(id); });
      write(client,'ready',{},client.seq);
      presence(id);
    },
    close() { clearInterval(pump); clearInterval(heartbeat); for (const group of clients.values()) for (const client of group) client.res.end(); clients.clear(); }
  };
}
