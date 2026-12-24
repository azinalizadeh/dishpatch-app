import { categories, labels, dietaryNeeds, validateClaim } from '/shared/validation.js';
import { computeCoverage, coverageHint } from '/shared/coverage.js';

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initials=name=>Array.from(name).slice(0,2).join('').toUpperCase();
const tags=values=>values.map(value=>`<span class="tag">${escape(value)}</span>`).join('');
const avatar=p=>`<span class="avatar ${p.role==='host'?'host':''}" aria-hidden="true">${escape(initials(p.name))}</span>`;

function coverageMeter(rows) {
  if (!rows.length) return '<div class="banner banner-ok">No one has listed dietary needs yet. Coverage appears here when guests join with needs.</div>';
  return `<div class="meter">${rows.map(row=>`<div class="coverage-row" data-need="${row.need}"><div class="coverage-label"><strong>${row.need}</strong><span class="coverage-status ${row.status}">${row.status==='ok'?'Covered':row.status==='gap'?'Gap — Nothing yet':`Thin — ${row.message}`}</span></div><p class="small muted">${row.guests} ${row.guests===1?'guest needs':'guests need'} it · ${row.dishes} ${row.dishes===1?'dish fits':'dishes fit'}</p><div class="coverage-bar ${row.status}" role="img" aria-label="${row.need}: ${row.dishes} compatible dishes"><span style="width:${Math.min(100,row.dishes*25)}%"></span></div></div>`).join('')}</div>`;
}

const coverageRules=`<section class="card panel coverage-rules"><h2>How we decide</h2><ul class="small muted"><li><b>Covered</b>: at least one compatible main, plus one more compatible dish.</li><li><b>Thin</b>: compatible dishes exist, but there is no compatible main or only one compatible dish.</li><li><b>Gap</b>: guests need it and nothing on the board fits.</li><li>Vegan dishes count as vegetarian and dairy-free too.</li></ul></section>`;

export function mountBoard(main,id,api,notFound,fullCoverage=false,navigate=path=>location.assign(path)) {
  let stopped=false, data, source, offline=false, ready=false, count=0, loadVersion=0;
  let lossTimer,retryTimer,announcementTimer,lastMessage=Date.now(),pendingAnnouncement='';
  let dialog, selectedSlot, releasing=false, busy=false, conflict=false, optimistic;
  const slotVersions=new Map();
  function closeDialog() {
    if (busy) return;
    const slotId=selectedSlot;
    dialog?.close(); dialog?.remove(); dialog=null; selectedSlot=null;
    history.replaceState({},'',`/events/${id}`);
    (main.querySelector(`[data-slot="${slotId}"]`) || main.querySelector('#board-groups'))?.focus();
  }
  function dialogError(message, taken=false) {
    if (!dialog) return;
    conflict=taken;
    const banner=dialog.querySelector('[role="alert"]'); banner.textContent=message; banner.hidden=false;
    updateDialog();
  }
  function updateDialog() {
    if (!dialog) return;
    dialog.querySelectorAll('input,.chip').forEach(el=>el.disabled=busy || conflict);
    const submit=dialog.querySelector('[type="submit"]');
    submit.disabled=busy || (!conflict && !ready);
    submit.setAttribute('aria-busy',String(busy));
    submit.innerHTML=busy?`<span class="spin" aria-hidden="true"></span>${releasing?'Releasing…':'Claiming…'}`:conflict?'Back to board':releasing?'Release dish':'Claim slot';
    dialog.querySelector('[data-cancel]').disabled=busy;
    dialog.querySelector('.connection-help').hidden=ready || conflict;
    updatePreview();
  }
  function updatePreview() {
    const preview=dialog?.querySelector('.coverage-preview');
    if (!preview || !data) return;
    const selected=[...dialog.querySelectorAll('.chip[aria-pressed="true"]')].map(el=>el.textContent);
    const before=computeCoverage(data.participants,data.slots);
    const after=computeCoverage(data.participants,data.slots.map(slot=>slot.id===selectedSlot?{...slot,claim:{tags:selected}}:slot));
    const improved=before.find(row=>row.status!=='ok' && after.some(next=>next.need===row.need && (next.status==='ok' || (row.status==='gap' && next.dishes>0) || next.mains>row.mains)));
    preview.hidden=!improved || conflict;
    if (improved) {
      const next=after.find(row=>row.need===improved.need);
      const mainGap=!improved.mains && next.mains;
      preview.textContent=`This ${next.status==='ok' || mainGap?'covers':'helps fill'} the ${improved.need.toLowerCase()}${mainGap?' main':''} gap for ${improved.guests} ${improved.guests===1?'guest':'guests'}.`;
    }
  }
  function openDialog(slotId, release=false) {
    if (dialog || !ready) return;
    const slot=data.slots.find(s=>s.id===slotId);
    if (!slot || (release ? slot.claim?.participantId!==data.participant.id : slot.claim)) return;
    selectedSlot=slotId; releasing=release; conflict=false;
    const group=data.slots.filter(s=>s.category===slot.category);
    dialog=document.createElement('dialog'); dialog.className='claim-dialog';
    dialog.setAttribute('aria-labelledby','claim-title');
    dialog.setAttribute('aria-modal','true');
    if (release) dialog.setAttribute('role','alertdialog');
    dialog.innerHTML=`<form novalidate><div><p class="xs muted eyebrow"><span class="cat-dot" style="--c:var(--cat-${slot.category})">${labels[categories.indexOf(slot.category)]}</span> · slot ${group.indexOf(slot)+1} of ${group.length}</p><h2 id="claim-title">${release?`Release ‘${escape(slot.claim.dish)}’?`:'What are you bringing?'}</h2></div>
      <div class="banner banner-err" role="alert" hidden></div>
      ${release?'<p class="muted">This opens the slot for someone else to bring a dish.</p>':`<div class="field"><label for="dish-name">Dish</label><input class="input" id="dish-name" maxlength="60" autocomplete="off" aria-describedby="dish-error"><span class="err" id="dish-error" hidden></span></div><fieldset class="slot-field"><legend>It's suitable for…</legend><div class="chips">${dietaryNeeds.map(tag=>`<button type="button" class="chip" aria-pressed="false">${tag}</button>`).join('')}</div></fieldset>`}
      ${release?'':'<div class="banner banner-ok coverage-preview" role="status" hidden></div>'}
      <p class="connection-help small" role="status" hidden>Connection lost. Reconnecting… Changes are paused.</p>
      <div class="actions"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">${release?'Release dish':'Claim slot'}</button></div></form>`;
    document.body.append(dialog); dialog.showModal();
    (dialog.querySelector('input') || dialog.querySelector('[data-cancel]')).focus();
    if (!release) history.replaceState({},'',`/events/${id}?claim=${slotId}`);
    dialog.querySelector('[data-cancel]').onclick=closeDialog;
    dialog.oncancel=e=>{e.preventDefault();closeDialog();};
    dialog.onkeydown=e=>{
      if (e.key!=='Tab') return;
      const controls=[...dialog.querySelectorAll('input:not(:disabled),button:not(:disabled)')];
      const first=controls[0],last=controls.at(-1);
      if (!first) { e.preventDefault(); return; }
      if (e.shiftKey && document.activeElement===first) {e.preventDefault();last.focus();}
      else if (!e.shiftKey && document.activeElement===last) {e.preventDefault();first.focus();}
    };
    dialog.onclick=e=>{ if (!release && e.target===dialog) {const r=dialog.getBoundingClientRect(); if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) closeDialog();} };
    dialog.querySelectorAll('.chip').forEach(button=>button.onclick=()=>{button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));updatePreview();});
    const field=dialog.querySelector('input');
    if (field) field.oninput=()=>{field.removeAttribute('aria-invalid');dialog.querySelector('#dish-error').hidden=true;};
    dialog.querySelector('form').onsubmit=submitClaim;
  }
  function acceptResult(result) {
    // Never overwrite a later SSE event with a delayed HTTP response. Do not
    // advance the stream cursor: unrelated events still need to be replayed.
    if (result.slot && result.seq>=data.seq) {
      const index=data.slots.findIndex(s=>s.id===result.slot.id);
      if (index>=0) data.slots[index]=result.slot;
      slotVersions.set(result.slot.id,result.seq);
    }
  }
  async function submitClaim(e) {
    e.preventDefault(); if (busy) return;
    if (conflict) return closeDialog();
    if (!ready) return;
    const slotId=selectedSlot, release=releasing;
    let input;
    if (!release) {
      const result=validateClaim({dish:dialog.querySelector('input').value,tags:[...dialog.querySelectorAll('.chip[aria-pressed="true"]')].map(el=>el.textContent)});
      const field=dialog.querySelector('input'),error=dialog.querySelector('#dish-error');
      error.hidden=!result.errors; field.setAttribute('aria-invalid',String(Boolean(result.errors)));
      if (result.errors) {error.textContent=result.errors.dish;field.focus();return;}
      input=result.data;
    }
    busy=true;
    dialog.querySelector('[role="alert"]').hidden=true;
    optimistic={id:slotId,claim:release?null:{participantId:data.participant.id,...input}};
    updateDialog(); draw();
    try {
      const result=await api(`/api/events/${id}/slots/${slotId}/claim`,release?{method:'DELETE'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
      if (stopped) return;
      acceptResult(result); optimistic=null; busy=false; draw(release?undefined:slotId); closeDialog();
    } catch(err) {
      if (stopped) return;
      optimistic=null; busy=false;
      if ([401,404].includes(err.status)) return missing();
      acceptResult(err); draw();
      dialogError(err.code==='SLOT_TAKEN'?err.message:err.errors?.dish || (err.status?err.message:"Couldn't reach Dishpatch — try again"),err.code==='SLOT_TAKEN');
      // A lost response may still have committed; refresh authoritative state.
      if (!err.status) load();
    }
  }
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
    dialog?.remove(); dialog=null;
  }
  function missing() { dispose(); notFound(); }
  function status() {
    connection.classList.toggle('off',!ready);
    connection.querySelector('span').textContent=ready?`Live · ${count} here`:offline?'Reconnecting…':'Connecting…';
    const banner=main.querySelector('#board-offline'); if (banner) banner.hidden=!offline;
    main.querySelectorAll('.slot.open .availability').forEach(el=>el.textContent=offline?'Paused':'Open');
    main.querySelectorAll('[data-slot]').forEach(el=>el.disabled=!ready || busy);
    updateDialog();
  }
  function disconnected() {
    if (stopped) return;
    ready=false;
    status();
    if (!lossTimer) lossTimer=setTimeout(()=>{ lossTimer=null; if (!ready && !stopped) { offline=true; status(); } },2000);
  }
  function draw(changedSlot) {
    const {event,participants,participant}=data;
    const focusedSlot=main.contains(document.activeElement)?document.activeElement.dataset.slot:null;
    const slots=data.slots.map(s=>optimistic?.id===s.id?{...s,claim:optimistic.claim}:s);
    const claimed=slots.filter(s=>s.claim).length;
    const coverage=computeCoverage(participants,slots);
    const issues=coverage.filter(row=>row.status!=='ok');
    const coveragePath=`/events/${id}/coverage`;
    if (fullCoverage) {
      document.title=`Dishpatch — Dietary coverage`;
      main.innerHTML=`<div class="wrap coverage-page"><a class="btn btn-ghost coverage-back" data-board-nav href="/events/${id}">← Back to board</a><h1 tabindex="-1">Dietary coverage</h1><p class="muted">What guests need vs. what's on the board. Updates live as dishes are claimed.</p><div id="board-offline" class="banner banner-err" role="status" ${offline?'':'hidden'}>Connection lost. Reconnecting…</div><section class="card panel coverage-full" aria-label="Dietary needs">${coverageMeter(coverage)}</section>${coverageRules}</div>`;
      bindNavigation(); status(); return;
    }
    document.title=`Dishpatch — ${event.title}`;
    main.innerHTML=`<a class="skip-board" href="#board-groups">Skip to board</a><div class="wrap">
      <div id="board-offline" class="banner banner-err" role="status" ${offline?'':'hidden'}>Connection lost. Reconnecting…</div>
      <div class="board-head"><div><h1 tabindex="-1">${escape(event.title)}</h1><div class="meta"><span>📅 ${escape(new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(event.date)))}</span>${event.location?`<span>📍 ${escape(event.location)}</span>`:''}<span>${claimed} of ${slots.length} claimed</span></div></div></div>
      <a class="banner ${issues.length?'banner-warn':'banner-ok'} mobile-cov" data-board-nav href="${coveragePath}"><span>${issues.length?issues.map(row=>`${row.need}: ${row.message}`).join(' · '):coverage.length?'All listed dietary needs are covered.':'No one has listed dietary needs yet.'} <u>See coverage</u></span></a>
      <div class="board-grid"><div class="groups" id="board-groups" tabindex="-1">
      ${claimed===0?'<div class="banner banner-ok">Nothing claimed yet. Be the first — pick any open slot.</div>':''}
      ${categories.map((category,index)=>{
        const group=slots.filter(s=>s.category===category); if (!group.length) return '';
        const n=group.filter(s=>s.claim).length;
        return `<section class="group" aria-label="${labels[index]}"><h2><span class="cat-dot" style="--c:var(--cat-${category})">${labels[index]}</span><span class="count">${n}/${group.length}${n===group.length?' ✓':''}</span></h2><div class="slots">${group.map((slot,i)=>{
          const label=`${labels[index]} slot ${i+1}`;
          if (!slot.claim) return `<button class="slot open ${optimistic?.id===slot.id?'optimistic':''}" data-slot="${slot.id}" aria-label="Claim open ${label}"><strong class="availability">${offline?'Paused':'Open'}</strong>${coverageHint(coverage,category)?`<span class="hint">${coverageHint(coverage,category)}</span>`:''}<span class="small">${label}</span></button>`;
          const owner=participants.find(p=>p.id===slot.claim.participantId) || {name:'Guest',role:'guest'};
          const mine=owner.id===participant.id;
          return `<article class="slot claimed ${mine?'mine':''} ${optimistic?.id===slot.id?'optimistic':''} ${changedSlot===slot.id?'just':''}" style="--c:var(--cat-${category})" aria-label="${label}: ${escape(slot.claim.dish)}, brought by ${escape(owner.name)}"><span class="dish">${escape(slot.claim.dish)}</span>${mine?`<button class="release" data-slot="${slot.id}" aria-label="Release ${escape(slot.claim.dish)}">×</button>`:''}<span class="by">${avatar(owner)}${escape(owner.name)}${mine?' · you':''}</span><span class="chips">${tags(slot.claim.tags)}</span></article>`;
        }).join('')}</div></section>`;
      }).join('')}</div>
      <aside class="board-side" aria-label="Dietary coverage and guests"><section class="card panel compact-coverage"><h2>Dietary coverage</h2><p class="small muted">Based on guests' needs and dish tags.</p>${coverageMeter(coverage)}<a class="btn btn-ghost btn-sm" data-board-nav href="${coveragePath}">Details →</a></section><section class="card panel guest-panel" aria-label="Guests"><h2>Who's coming <span class="muted small">(${participants.length})</span></h2><ul class="people">${participants.map(p=>`<li>${avatar(p)}<div class="person"><span>${escape(p.name)}${p.id===participant.id?' (you)':''}</span><div class="chips">${p.role==='host'?'<span class="tag">Host</span>':''}${tags(p.needs)}</div></div></li>`).join('')}</ul></section></aside></div></div>`;
    bindNavigation();
    status();
    main.querySelectorAll('[data-slot]').forEach(button=>button.onclick=()=>openDialog(button.dataset.slot,button.classList.contains('release')));
    if (focusedSlot) (main.querySelector(`[data-slot="${focusedSlot}"]`) || main.querySelector('#board-groups'))?.focus();
  }
  function bindNavigation() {
    main.querySelectorAll('[data-board-nav]').forEach(link=>link.onclick=e=>{if(e.button===0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey){e.preventDefault();navigate(link.getAttribute('href'));}});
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
      if (seq<(slotVersions.get(value.id) || 0)) { data.seq=seq; return; }
      if (type==='slot.removed') data.slots=data.slots.filter(s=>s.id!==value.id);
      else upsert(data.slots);
      if (optimistic?.id===value.id) optimistic=null;
      const owner=data.participants.find(p=>p.id===value.claim?.participantId);
      if (dialog && !releasing && selectedSlot===value.id && value.claim && value.claim.participantId!==data.participant.id) dialogError(`${owner?.name || 'Another guest'} just claimed this slot. Pick another open slot.`,true);
      announce(value.claim?`${owner?.name || 'A guest'} claimed ${value.claim.dish} in ${labels[categories.indexOf(value.category)]}.`:'The open slots have been updated.');
    } else if (type==='event.updated') { Object.assign(data.event,value); announce('Event details updated.'); }
    data.seq=seq; draw(type==='slot.claimed'?value.id:undefined);
  }
  function connect() {
    loadVersion++;
    source?.close(); if (stopped) return;
    const stream=new EventSource(`/api/events/${id}/stream?since=${data.seq}`); source=stream;
    stream.addEventListener('ready',()=>{ if (source!==stream || stopped) return; ready=true; offline=false; lastMessage=Date.now(); clearTimeout(lossTimer); lossTimer=null; status();
      const requested=new URLSearchParams(location.search).get('claim');
      if (requested && !dialog && !fullCoverage) {
        if (data.slots.some(s=>s.id===requested && !s.claim)) openDialog(requested);
        else history.replaceState({},'',`/events/${id}`);
      }
    });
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
    else main.innerHTML=fullCoverage?'<div class="wrap coverage-page" role="status" aria-label="Loading dietary coverage"><div class="skeleton board-skeleton-title"></div><div class="card panel meter">'+Array.from({length:3},()=>'<div class="skeleton" style="height:64px" aria-hidden="true"></div>').join('')+'</div><span class="sr-only">Loading dietary coverage…</span></div>':'<div class="wrap" role="status" aria-label="Loading board"><div class="skeleton board-skeleton-title"></div><div class="board-grid"><div class="slots">'+Array.from({length:9},()=>'<div class="slot skeleton" aria-hidden="true"></div>').join('')+'</div><div class="skeleton board-skeleton-guests"></div></div><span class="sr-only">Loading board…</span></div>';
    try {
      const snapshot=await api(`/api/events/${id}`);
      if (stopped || version!==loadVersion) return;
      const first=!data; data=snapshot; slotVersions.clear(); optimistic=null; draw(); if (first) main.querySelector('h1').focus();
      const current=data.slots.find(s=>s.id===selectedSlot);
      if (dialog && !releasing && current?.claim) {
        const owner=data.participants.find(p=>p.id===current.claim.participantId);
        dialogError(`${owner?.name || 'A guest'} claimed this slot. Pick another open slot.`,true);
      }
      connect();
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
