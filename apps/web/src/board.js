import { categories, labels } from '/shared/validation.js';

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initials=name=>Array.from(name).slice(0,2).join('').toUpperCase();
const tags=values=>values.map(value=>`<span class="tag">${escape(value)}</span>`).join('');
const avatar=p=>`<span class="avatar ${p.role==='host'?'host':''}" aria-hidden="true">${escape(initials(p.name))}</span>`;

export function mountBoard(main,id,api,notFound) {
  let stopped=false, data, source, offline=false, ready=false, count=0, loadVersion=0;
  let lossTimer,retryTimer,announcementTimer,lastMessage=Date.now(),pendingAnnouncement='';
  const connection=document.createElement('div'); connection.className='conn off';
  connection.innerHTML='<i aria-hidden="true"></i><span>Connecting…</span>';
  document.querySelector('.topbar').append(connection);
  const announcements=document.createElement('div'); announcements.className='sr-only'; announcements.setAttribute('aria-live','polite'); announcements.setAttribute('aria-atomic','true');
  main.after(announcements);
  function announce(message) {
    pendingAnnouncement=message;
    if (!announcementTimer) announcementTimer=setTimeout(()=>{ announcements.textContent=pendingAnnouncement; announcementTimer=null; },2000);
  }
  function dispose() {
    stopped=true; source?.close(); clearTimeout(lossTimer); clearTimeout(retryTimer); clearTimeout(announcementTimer); clearInterval(watchdog);
    window.removeEventListener('offline',disconnected); window.removeEventListener('online',online);
    connection.remove(); announcements.remove();
  }
  function missing() { dispose(); notFound(); }
  function status() {
    connection.classList.toggle('off',!ready);
    connection.querySelector('span').textContent=ready?`Live · ${count} here`:offline?'Reconnecting…':'Connecting…';
    const banner=main.querySelector('#board-offline'); if (banner) banner.hidden=!offline;
    main.querySelectorAll('.slot.open .availability').forEach(el=>el.textContent=offline?'Paused':'Open');
  }
  function disconnected() {
    if (stopped) return;
    ready=false;
    if (!lossTimer) lossTimer=setTimeout(()=>{ lossTimer=null; if (!ready && !stopped) { offline=true; status(); } },2000);
  }
  function draw(changedSlot) {
    const {event,slots,participants,participant}=data;
    const claimed=slots.filter(s=>s.claim).length;
    document.title=`Dishpatch — ${event.title}`;
    main.innerHTML=`<a class="skip-board" href="#board-groups">Skip to board</a><div class="wrap">
      <div id="board-offline" class="banner banner-err" role="status" ${offline?'':'hidden'}>Connection lost. Reconnecting…</div>
      <div class="board-head"><div><h1 tabindex="-1">${escape(event.title)}</h1><div class="meta"><span>📅 ${escape(new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(event.date)))}</span>${event.location?`<span>📍 ${escape(event.location)}</span>`:''}<span>${claimed} of ${slots.length} claimed</span></div></div></div>
      <div class="board-grid"><div class="groups" id="board-groups" tabindex="-1">
      ${claimed===0?'<div class="banner banner-ok">Nothing claimed yet. All slots are open.</div>':''}
      ${categories.map((category,index)=>{
        const group=slots.filter(s=>s.category===category); if (!group.length) return '';
        const n=group.filter(s=>s.claim).length;
        return `<section class="group" aria-label="${labels[index]}"><h2><span class="cat-dot" style="--c:var(--cat-${category})">${labels[index]}</span><span class="count">${n}/${group.length}${n===group.length?' ✓':''}</span></h2><div class="slots">${group.map((slot,i)=>{
          const label=`${labels[index]} slot ${i+1}`;
          if (!slot.claim) return `<article class="slot open" aria-label="${label}: open"><strong class="availability">${offline?'Paused':'Open'}</strong><span class="small">${label}</span></article>`;
          const owner=participants.find(p=>p.id===slot.claim.participantId) || {name:'Guest',role:'guest'};
          const mine=owner.id===participant.id;
          return `<article class="slot claimed ${mine?'mine':''} ${changedSlot===slot.id?'just':''}" style="--c:var(--cat-${category})" aria-label="${label}: ${escape(slot.claim.dish)}, brought by ${escape(owner.name)}"><span class="dish">${escape(slot.claim.dish)}</span><span class="by">${avatar(owner)}${escape(owner.name)}${mine?' · you':''}</span><span class="chips">${tags(slot.claim.tags)}</span></article>`;
        }).join('')}</div></section>`;
      }).join('')}</div>
      <aside class="card panel guest-panel" aria-label="Guests"><h2>Who's coming <span class="muted small">(${participants.length})</span></h2><ul class="people">${participants.map(p=>`<li>${avatar(p)}<div class="person"><span>${escape(p.name)}${p.id===participant.id?' (you)':''}</span><div class="chips">${p.role==='host'?'<span class="tag">Host</span>':''}${tags(p.needs)}</div></div></li>`).join('')}</ul></aside></div></div>`;
    status();
  }
  function apply(type,event) {
    if (stopped) return;
    lastMessage=Date.now();
    const seq=Number(event.lastEventId);
    if (seq<=data.seq) return;
    if (seq!==data.seq+1) return load();
    const value=JSON.parse(event.data);
    const upsert=(list)=>{ const index=list.findIndex(item=>item.id===value.id); if (index<0) list.push(value); else list[index]=value; };
    if (type.startsWith('participant.')) {
      if (type==='participant.removed') data.participants=data.participants.filter(p=>p.id!==value.id);
      else upsert(data.participants);
      announce(type==='participant.joined'?`${value.name} joined the board.`:'Guest list updated.');
    } else if (type.startsWith('slot.')) {
      if (type==='slot.removed') data.slots=data.slots.filter(s=>s.id!==value.id);
      else upsert(data.slots);
      const owner=data.participants.find(p=>p.id===value.claim?.participantId);
      announce(value.claim?`${owner?.name || 'A guest'} claimed ${value.claim.dish} in ${labels[categories.indexOf(value.category)]}.`:'The open slots have been updated.');
    } else if (type==='event.updated') { Object.assign(data.event,value); announce('Event details updated.'); }
    data.seq=seq; draw(type==='slot.claimed'?value.id:undefined);
  }
  function connect() {
    loadVersion++;
    source?.close(); if (stopped) return;
    const stream=new EventSource(`/api/events/${id}/stream?since=${data.seq}`); source=stream;
    stream.addEventListener('ready',()=>{ if (source!==stream || stopped) return; ready=true; offline=false; lastMessage=Date.now(); clearTimeout(lossTimer); lossTimer=null; status(); });
    stream.addEventListener('presence',event=>{ if (source!==stream || stopped) return; lastMessage=Date.now(); count=JSON.parse(event.data).count; status(); });
    for (const type of ['participant.joined','participant.updated','participant.removed','slot.claimed','slot.released','slot.updated','slot.removed','event.updated']) stream.addEventListener(type,event=>{ if (source===stream) apply(type,event); });
    stream.addEventListener('resync',()=>{ if (source===stream) load(); });
    stream.addEventListener('event.deleted',()=>{ if (source===stream) missing(); });
    stream.onerror=async()=>{
      if (source!==stream || stopped) return;
      disconnected();
      // EventSource hides HTTP status. Check access without replacing our cursor
      // or cache; the stream itself replays using the browser's Last-Event-ID.
      try { await api(`/api/events/${id}`); }
      catch(err) { if (!stopped && source===stream && [401,404].includes(err.status)) missing(); }
    };
  }
  async function load() {
    const version=++loadVersion;
    source?.close(); source=null; clearTimeout(retryTimer); ready=false;
    if (data) disconnected();
    else main.innerHTML='<div class="wrap" role="status" aria-label="Loading board"><div class="skeleton board-skeleton-title"></div><div class="board-grid"><div class="slots">'+Array.from({length:9},()=>'<div class="slot skeleton" aria-hidden="true"></div>').join('')+'</div><div class="skeleton board-skeleton-guests"></div></div><span class="sr-only">Loading board…</span></div>';
    try {
      const snapshot=await api(`/api/events/${id}`);
      if (stopped || version!==loadVersion) return;
      const first=!data; data=snapshot; draw(); if (first) main.querySelector('h1').focus(); connect();
    } catch(err) {
      if (stopped || version!==loadVersion) return;
      if ([401,404].includes(err.status)) return missing();
      if (data) { disconnected(); retryTimer=setTimeout(load,3000); }
      else {
        main.innerHTML='<div class="wrap"><div class="banner banner-err" role="alert">Couldn’t load your board. Check your connection and try again.</div><button class="btn btn-secondary" id="retry-board">Try again</button></div>';
        main.querySelector('#retry-board').onclick=load;
      }
    }
  }
  function online() { if (data) connect(); else load(); }
  window.addEventListener('offline',disconnected); window.addEventListener('online',online);
  const watchdog=setInterval(()=>{ if (data && source && Date.now()-lastMessage>10000) { disconnected(); lastMessage=Date.now(); connect(); } },1000);
  load();
  return dispose;
}
