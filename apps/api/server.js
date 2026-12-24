import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate, validateJoin, validateClaim, categories } from '../../packages/shared/validation.js';
import { createLiveBoard } from './live-board.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const token = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('hex');
export function createApp({ database = path.join(root, 'data/dishpatch.sqlite') } = {}) {
  if (database !== ':memory:') mkdirSync(path.dirname(database), { recursive: true });
  const db = new DatabaseSync(database);
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, title TEXT, date TEXT, location TEXT, hostName TEXT, invite TEXT UNIQUE, hostHash TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS slots (id TEXT PRIMARY KEY, eventId TEXT REFERENCES events(id) ON DELETE CASCADE, category TEXT);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, eventId TEXT REFERENCES events(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS attempts (ip TEXT, created INTEGER);`);
  db.exec(`CREATE TABLE IF NOT EXISTS participants (id TEXT PRIMARY KEY, eventId TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, name TEXT NOT NULL, nameKey TEXT NOT NULL, needs TEXT NOT NULL, role TEXT NOT NULL, UNIQUE(eventId, nameKey));`);
  if (!db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'participantId')) {
    db.exec('ALTER TABLE sessions ADD COLUMN participantId TEXT REFERENCES participants(id) ON DELETE CASCADE');
  }
  // Backfill Feature 1 boards and their host sessions without replacing saved links.
  for (const event of db.prepare("SELECT * FROM events WHERE id NOT IN (SELECT eventId FROM participants WHERE role='host')").all()) {
    db.prepare('INSERT INTO participants VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), event.id, event.hostName, event.hostName.toLowerCase(), '[]', 'host');
  }
  db.exec("UPDATE sessions SET participantId=(SELECT id FROM participants WHERE eventId=sessions.eventId AND role='host') WHERE participantId IS NULL");
  const live = createLiveBoard(db);
  const cleanup = () => {
    db.prepare('DELETE FROM events WHERE date < ?').run(new Date(Date.now() - 14*86400000).toISOString());
    db.prepare('DELETE FROM attempts WHERE created < ?').run(Date.now()-3600000);
  };
  cleanup();
  const timer = setInterval(cleanup, 3600000); timer.unref();
  const server = http.createServer(async (req, res) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    const missing = () => send(404, { code: 'NOT_FOUND', message: 'Nothing on this plate' });
    const url = new URL(req.url, 'http://localhost');
    const route = url.pathname;
    const cookie = (id, participantId = db.prepare("SELECT id FROM participants WHERE eventId=? AND role='host'").get(id).id) => {
      const value = token();
      db.prepare('INSERT INTO sessions (hash,eventId,participantId) VALUES (?, ?, ?)').run(hash(value), id, participantId);
      res.setHeader('Set-Cookie', `dishpatch_${id}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''}`);
    };
    const authorized = id => {
      const value = (req.headers.cookie || '').split('; ').find(c => c.startsWith(`dishpatch_${id}=`))?.split('=')[1];
      return value && db.prepare('SELECT p.* FROM sessions s JOIN participants p ON p.id=s.participantId WHERE s.hash=? AND s.eventId=?').get(hash(value), id);
    };
    const inviteMatch = route.match(/^\/api\/invites\/([^/]+)(\/join)?$/);
    const invalidInvite = () => send(404, { code:'INVITE_INVALID', message:'Nothing on this plate' });
    const preview = value => db.prepare('SELECT id,title,date,location,hostName FROM events WHERE invite=? AND date>=?').get(value, new Date(Date.now()-14*86400000).toISOString());
    const guestCount = id => db.prepare('SELECT COUNT(*) AS count FROM participants WHERE eventId=?').get(id).count;
    try {
      if (['POST','DELETE'].includes(req.method) && req.headers.origin && ![`http://${req.headers.host}`,`https://${req.headers.host}`].includes(req.headers.origin)) return send(403, {code:'ORIGIN_REJECTED'});
      const claimRoute=route.match(/^\/api\/events\/([\w-]+)\/slots\/([\w-]+)\/claim$/);
      if (claimRoute && ['POST','DELETE'].includes(req.method)) {
        const [,eventId,slotId]=claimRoute;
        let input;
        if (req.method==='POST') {
          let raw='';
          for await (const chunk of req) { raw+=chunk; if (Buffer.byteLength(raw)>16384) return send(413,{message:'Request too large.'}); }
          try { input=JSON.parse(raw); } catch { return send(400,{code:'VALIDATION',errors:{dish:'Invalid JSON.'}}); }
        }
        // No asynchronous work inside the transaction: capacity, ownership and
        // the durable live event commit together. The slot primary key is the
        // final database guarantee that a slot can have only one claim.
        db.exec('BEGIN IMMEDIATE');
        try {
          const participant=authorized(eventId);
          const slot=db.prepare('SELECT s.id,s.category FROM slots s JOIN events e ON e.id=s.eventId WHERE s.id=? AND s.eventId=? AND e.date>=?').get(slotId,eventId,new Date(Date.now()-14*86400000).toISOString());
          if (!participant || !slot) { db.exec('ROLLBACK'); return missing(); }
          const claim=db.prepare('SELECT c.*,p.name FROM claims c JOIN participants p ON p.id=c.participantId WHERE c.slotId=?').get(slotId);
          if (req.method==='POST') {
            const result=validateClaim(input);
            if (result.errors) { db.exec('ROLLBACK'); return send(400,{code:'VALIDATION',errors:result.errors}); }
            if (claim) {
              const snapshot=live.snapshot(eventId);
              db.exec('ROLLBACK');
              return send(409,{code:'SLOT_TAKEN',message:`${claim.name} just claimed this slot. Pick another open slot.`,slot:snapshot.slots.find(s=>s.id===slotId),seq:snapshot.seq});
            }
            if (db.prepare('SELECT COUNT(*) AS n FROM claims c JOIN slots s ON s.id=c.slotId WHERE s.eventId=? AND c.participantId=?').get(eventId,participant.id).n>=3) {
              db.exec('ROLLBACK'); return send(409,{code:'CLAIM_LIMIT',message:"You're already bringing 3 dishes — release one to claim another"});
            }
            db.prepare('INSERT INTO claims (slotId,participantId,dish,tags) VALUES (?,?,?,?)').run(slotId,participant.id,result.data.dish,JSON.stringify(result.data.tags));
          } else {
            if (!claim || claim.participantId!==participant.id) { db.exec('ROLLBACK'); return send(403,{code:'NOT_OWNER',message:"That isn't your claim."}); }
            db.prepare('DELETE FROM claims WHERE slotId=? AND participantId=?').run(slotId,participant.id);
          }
          const snapshot=live.snapshot(eventId);
          db.exec('COMMIT');
          return send(200,{slot:snapshot.slots.find(s=>s.id===slotId),seq:snapshot.seq});
        } catch (err) { db.exec('ROLLBACK'); throw err; }
      }
      if (req.method === 'POST') {
        if (inviteMatch && inviteMatch[2]) {
          if (!preview(inviteMatch[1])) return invalidInvite();
          let raw = '';
          for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw)>16384) return send(413, { message:'Request too large.' }); }
          let input;
          try { input=JSON.parse(raw); } catch { return send(400, { code:'VALIDATION', errors:{name:'Invalid JSON.'} }); }
          const result=validateJoin(input);
          if (result.errors) return send(400, { code:'VALIDATION', errors:result.errors });
          db.exec('BEGIN IMMEDIATE');
          try {
            const event=preview(inviteMatch[1]);
            if (!event) { db.exec('ROLLBACK'); return invalidInvite(); }
            const existing=authorized(event.id);
            if (existing) { db.exec('COMMIT'); return send(200, {eventId:event.id}); }
            const taken=db.prepare('SELECT name FROM participants WHERE eventId=? AND nameKey=?').get(event.id,result.data.name.toLowerCase());
            if (taken) { db.exec('ROLLBACK'); return send(409, {code:'NAME_TAKEN', errors:{name:`Someone called ${taken.name} is already here — add an initial?`}}); }
            if (guestCount(event.id)>=100) { db.exec('ROLLBACK'); return send(409, {code:'EVENT_FULL',message:'This board is full — 100 people have already joined.'}); }
            const id=randomUUID();
            db.prepare('INSERT INTO participants VALUES (?, ?, ?, ?, ?, ?)').run(id,event.id,result.data.name,result.data.name.toLowerCase(),JSON.stringify(result.data.needs),'guest');
            cookie(event.id,id);
            db.exec('COMMIT');
            return send(201, {eventId:event.id});
          } catch (err) { db.exec('ROLLBACK'); throw err; }
        }
        if (route === '/api/events') {
          let raw = '';
          for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 16384) return send(413, { message: 'Request too large.' }); }
          let input;
          try { input = JSON.parse(raw); } catch { return send(400, { code: 'VALIDATION', message: 'Invalid JSON.' }); }
          const result = validate(input);
          if (result.errors) return send(400, { code: 'VALIDATION', errors: result.errors });
          const ip = hash(req.socket.remoteAddress || 'local');
          const recent = db.prepare('SELECT created FROM attempts WHERE ip=? AND created>? ORDER BY created').all(ip, Date.now()-3600000);
          if (recent.length >= 5) {
            const seconds = Math.ceil((recent[0].created + 3600000 - Date.now())/1000);
            res.setHeader('Retry-After', seconds);
            return send(429, { code: 'RATE_LIMITED', message: `You've made a lot of boards — try again in ${Math.ceil(seconds/60)} minutes.` });
          }
          const event = { ...result.data, date: new Date(result.data.date).toISOString(), id: randomUUID(), invite: token() };
          const hostToken = token();
          db.exec('BEGIN');
          try {
            db.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?)').run(event.id, event.title, event.date, event.location, event.hostName, event.invite, hash(hostToken));
            db.prepare('INSERT INTO participants VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(),event.id,event.hostName,event.hostName.toLowerCase(),'[]','host');
            const insert = db.prepare('INSERT INTO slots VALUES (?, ?, ?)');
            for (const category of categories) for (let i=0;i<event.slots[category];i++) insert.run(randomUUID(), event.id, category);
            db.prepare('INSERT INTO attempts VALUES (?, ?)').run(ip, Date.now());
            cookie(event.id);
            db.exec('COMMIT');
          } catch (err) { db.exec('ROLLBACK'); throw err; }
          return send(201, { event, invitePath: `/e/${event.invite}`, hostPath: `/h/${hostToken}` });
        }
        const match = route.match(/^\/api\/host-links\/([\w-]{43})\/session$/);
        if (match) {
          const event = db.prepare('SELECT id FROM events WHERE hostHash=? AND date>=?').get(hash(match[1]), new Date(Date.now()-14*86400000).toISOString());
          if (!event) return missing();
          cookie(event.id); return send(200, { eventId: event.id });
        }
        return missing();
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return missing();
      if (inviteMatch && !inviteMatch[2]) {
        const event=preview(inviteMatch[1]);
        if (!event) return invalidInvite();
        return send(200, {event:{...event,guestCount:guestCount(event.id)},joined:Boolean(authorized(event.id))});
      }
      const match = route.match(/^\/api\/events\/([\w-]+)(\/stream)?$/);
      if (match) {
        const id = match[1];
        let participant,event,snapshot;
        // The snapshot and its cursor describe one database version, even if a
        // separate process commits while this request is being read.
        db.exec('BEGIN');
        try {
          participant=authorized(id);
          event=participant && db.prepare('SELECT id,title,date,location,hostName,invite FROM events WHERE id=? AND date>=?').get(id, new Date(Date.now()-14*86400000).toISOString());
          if (event && !match[2]) snapshot=live.snapshot(id);
        } finally { db.exec('COMMIT'); }
        if (!participant || !event) return missing();
        if (match[2]) {
          if (req.method === 'HEAD') { res.writeHead(200, {'Content-Type':'text/event-stream'}); return res.end(); }
          return live.connect(req,res,id,()=>authorized(id),url);
        }
        event.slots = Object.fromEntries(categories.map(c => [c, 0]));
        for (const slot of snapshot.slots) event.slots[slot.category]++;
        const invitePath=participant.role==='host' ? `/e/${event.invite}` : undefined;
        delete event.invite;
        return send(200, { event, invitePath, ...snapshot, participant:{id:participant.id,name:participant.name,needs:JSON.parse(participant.needs),role:participant.role} });
      }
      if (route.startsWith('/api/')) return missing();
      let file;
      if (route === '/app.js') file = path.join(root, 'apps/web/src/app.js');
      else if (route === '/board.js') file = path.join(root, 'apps/web/src/board.js');
      else if (route.startsWith('/styles/')) file = path.join(root, 'apps/web/src', route);
      else if (route === '/shared/validation.js') file = path.join(root, 'packages/shared/validation.js');
      else if (route === '/shared/coverage.js') file = path.join(root, 'packages/shared/coverage.js');
      else if (route.startsWith('/vendor/zod/')) file = path.join(root, 'node_modules/zod', route.slice(12));
      else if (/^\/fonts\/[a-z-]+\/files\/[a-z0-9-]+\.woff2$/.test(route)) file = path.join(root, 'node_modules/@fontsource', route.slice(7));
      else if (!path.extname(route)) file = path.join(root, 'apps/web/index.html');
      else return missing();
      if (!path.resolve(file).startsWith(root)) return missing();
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
      try { const content = readFileSync(file); res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }); res.end(req.method === 'HEAD' ? undefined : content); }
      catch (err) { if (err.code === 'ENOENT') return missing(); throw err; }
    } catch (err) {
      const requestId = randomUUID();
      console.error(`Request ${requestId}:`, err.message);
      send(500, { code: 'INTERNAL', message: 'Something broke on our side. Please try again.', requestId });
    }
  });
  const close = server.close.bind(server);
  server.close = callback => { live.close(); return close(callback); };
  server.on('close', () => { clearInterval(timer); db.close(); });
  return server;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, () => console.log(`Dishpatch is ready at http://localhost:${port}`));
}
