import { validate, categories, labels } from '/shared/validation.js';

const main = document.querySelector('#main');
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
let creation = null;
let hostCopied = false;
let toastTimer;
const total = slots => Object.values(slots).reduce((a,b) => a+b, 0);
const meta = event => `${new Intl.DateTimeFormat(undefined, { dateStyle:'medium', timeStyle:'short' }).format(new Date(event.date))} · ${total(event.slots)} slots`;
function toast(text, persistent = false) {
  clearTimeout(toastTimer);
  const box = document.querySelector('#toast'); box.textContent = text; box.hidden = false;
  if (!persistent) toastTimer = setTimeout(() => box.hidden = true, 5000);
}
async function api(url, options) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.message || 'Please try again.'), data, { status: res.status });
  return data;
}
const post = body => ({ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
function needsWarning() { return creation?.hostPath && !hostCopied; }
window.addEventListener('beforeunload', event => { if (needsWarning()) { event.preventDefault(); event.returnValue = ''; } });
function navigate(path) {
  if (needsWarning() && !confirm("Have you saved your private host link? It won't be shown again after you leave.")) return;
  creation = null;
  history.pushState({}, '', path); render();
}
document.querySelector('.logo').addEventListener('click', e => { e.preventDefault(); navigate('/'); });
window.addEventListener('popstate', () => {
  if (needsWarning() && !confirm("Leave without saving your private host link? It won't be shown again.")) {
    history.pushState({}, '', `/events/${creation.event.id}/share`); return;
  }
  creation = null; render();
});

function createScreen() {
  document.title = 'Dishpatch — Create a board';
  main.innerHTML = `<div class="wrap create-grid">
    <div class="hero-copy"><p class="xs muted eyebrow">Potluck sign-up, minus the spreadsheet</p>
      <h1>Who's bringing <em>what?</em></h1>
      <p class="lede">Make a board, share one link, and watch dishes get claimed live. Dishpatch also tells you when nobody's bringing anything your vegan friends can eat.</p>
      <div class="stickers" aria-hidden="true"><div class="example-sticker" style="--c:var(--cat-main)"><b>Ghormeh sabzi</b><span><i class="avatar">RZ</i> Reza</span></div><div class="example-sticker" style="--c:var(--cat-dessert)"><b>Saffron rice pudding</b><span><i class="avatar">LE</i> Leila</span></div></div>
    </div>
    <form class="card form" novalidate aria-describedby="create-err"><h2>New potluck</h2>
      <div id="create-err" class="banner banner-err" role="alert" tabindex="-1" hidden></div>
      ${field('title','Event name', 'text', 'Friendsgiving at Mina’s',80)}
      <div class="row">${field('date','Date &amp; time','datetime-local','')}${field('location','Where <span class="muted">(optional)</span>','text','Mina’s flat, 3rd floor',200)}</div>
      ${field('hostName','Your name','text','Mina',40)}
      <fieldset class="field slot-field"><legend>Slots to fill</legend><div class="slot-config">${categories.map((c,i) => `<div class="line"><span class="cat-dot" style="--c:var(--cat-${c})">${labels[i]}</span><span class="stepper" data-category="${c}"><button type="button" aria-label="Fewer ${labels[i].toLowerCase()}" data-step="-1">−</button><span aria-live="polite">${i<2?3:2}</span><button type="button" aria-label="More ${labels[i].toLowerCase()}" data-step="1">+</button></span></div>`).join('')}</div><span class="err" id="slots-err" hidden></span><span class="xs muted" id="slot-total">12 of 40 slots</span></fieldset>
      <button class="btn btn-primary" type="submit">Create board</button>
      <p class="xs muted">No account needed. Boards and guest names are deleted 14 days after the event.</p>
    </form></div>`;
  const form = main.querySelector('form');
  const slots = { main:3, side:3, salad:2, dessert:2, drinks:2 };
  function step(category, amount) {
    const n = slots[category]+amount;
    if (n<0 || n>12 || (amount>0 && total(slots)>=40)) return;
    slots[category] = n;
    form.querySelectorAll('.stepper').forEach(el => {
      const value = slots[el.dataset.category]; el.querySelector('span').textContent = value;
      el.querySelector('[data-step="-1"]').disabled = value === 0;
      el.querySelector('[data-step="1"]').disabled = value === 12 || total(slots) === 40;
    });
    form.querySelector('#slot-total').textContent = `${total(slots)} of 40 slots`;
    refreshErrors();
  }
  form.querySelectorAll('.stepper').forEach(el => {
    el.addEventListener('click', e => { if(e.target.dataset.step) step(el.dataset.category, Number(e.target.dataset.step)); });
    el.addEventListener('keydown', e => { if(['ArrowUp','ArrowDown'].includes(e.key)) { e.preventDefault(); step(el.dataset.category,e.key==='ArrowUp'?1:-1); } });
  });
  function errors(messages, summary) {
    for (const key of ['title','date','location','hostName','slots']) {
      const err = document.getElementById(`${key}-err`); err.textContent = messages[key] || ''; err.hidden = !messages[key];
      const input = form.elements.namedItem(key);
      if (input) { input.setAttribute('aria-invalid', Boolean(messages[key])); input.classList.toggle('is-error', Boolean(messages[key])); }
    }
    const banner = document.querySelector('#create-err');
    banner.textContent = summary || `Fix ${Object.keys(messages).length} ${Object.keys(messages).length===1?'field':'fields'} to create your board.`;
    banner.hidden = false; banner.focus();
    banner.dataset.validation = String(Object.keys(messages).length > 0);
  }
  function refreshErrors() {
    const banner = form.querySelector('#create-err');
    if (banner.dataset.validation !== 'true') return;
    const current = validate({ ...Object.fromEntries(new FormData(form)), slots }).errors || {};
    for (const key of ['title','date','location','hostName','slots']) {
      if (current[key]) continue;
      document.getElementById(`${key}-err`).hidden = true;
      const input = form.elements.namedItem(key);
      if (input) { input.classList.remove('is-error'); input.setAttribute('aria-invalid','false'); }
    }
    const count = [...form.querySelectorAll('.err')].filter(el => !el.hidden).length;
    banner.hidden = count === 0;
    if (count) banner.textContent = `Fix ${count} ${count===1?'field':'fields'} to create your board.`;
  }
  form.addEventListener('input', refreshErrors);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (form.getAttribute('aria-busy') === 'true') return;
    const input = Object.fromEntries(new FormData(form));
    const parsed = new Date(input.date);
    input.date = Number.isFinite(parsed.getTime()) ? parsed.toISOString() : '';
    input.slots = slots;
    const result = validate(input);
    if (result.errors) return errors(result.errors);
    form.querySelector('#create-err').hidden = true;
    form.querySelectorAll('.err').forEach(el => el.hidden = true);
    form.querySelectorAll('[aria-invalid]').forEach(el => { el.setAttribute('aria-invalid','false'); el.classList.remove('is-error'); });
    const buttons = [...form.querySelectorAll('button')]; const previous = buttons.map(b => b.disabled);
    buttons.forEach(b => b.disabled = true); form.querySelectorAll('input').forEach(el => el.readOnly = true);
    form.setAttribute('aria-busy','true');
    const submit = form.querySelector('[type="submit"]'); submit.innerHTML = '<span class="spin" aria-hidden="true"></span>Creating…';
    try {
      creation = await api('/api/events', post(result.data)); hostCopied = false;
      history.pushState({}, '', `/events/${creation.event.id}/share`); shareScreen(creation);
    } catch (err) {
      errors(err.errors || {}, err.errors ? undefined : err.status ? `${err.message}${err.requestId ? ` Request ID: ${err.requestId}` : ''}` : "Couldn't reach Dishpatch. Check your connection and try again. If the request reached the server, a board may have been created.");
      submit.textContent = 'Try again';
    } finally {
      buttons.forEach((b,i) => b.disabled = previous[i]); form.querySelectorAll('input').forEach(el => el.readOnly = false); form.removeAttribute('aria-busy');
    }
  });
}
function field(name, label, type, placeholder, max) {
  return `<div class="field"><label for="${name}">${label}</label><input class="input" id="${name}" name="${name}" type="${type}" placeholder="${placeholder}" ${max?`maxlength="${max}"`:''} ${name==='location'?'':'required'} aria-describedby="${name}-err"><span class="err" id="${name}-err" hidden></span></div>`;
}
function shareScreen(data) {
  document.title = 'Dishpatch — Share links';
  const { event, invitePath, hostPath } = data;
  const linkbox = (id, label, link) => `<div class="field"><label id="${id}-label">${label}</label><div class="linkbox"><code id="${id}-link" tabindex="0" aria-labelledby="${id}-label">${escape(location.origin+link)}</code><button class="btn btn-secondary btn-sm" data-copy="${id}" aria-label="Copy ${id==='invite'?'invite':'host'} link">Copy</button></div>${id==='host'?'<p class="small muted">This private link signs you in as the host on another device. Keep it somewhere safe.</p>':''}</div>`;
  main.innerHTML = `<div class="center"><div class="card share-card"><div><p class="xs muted eyebrow">Board created</p><h1 tabindex="-1">${escape(event.title)}</h1><p class="muted">${escape(meta(event))}</p>${event.location?`<p class="small muted">${escape(event.location)}</p>`:''}</div>
    ${linkbox('invite','Guest invite link — send this to the group',invitePath)}
    ${hostPath?linkbox('host','Your host link — keep this private',hostPath):'<div class="field"><label>Your host link — keep this private</label><p class="small muted">Your private host link was shown once when you created this board. Use the copy you saved. You’re still signed in as the host on this browser.</p></div>'}
    <div class="banner banner-warn"><span aria-hidden="true">🔑</span><span>We can't show the host link again. Save it now (bookmark or password manager).</span></div>
    <a class="btn btn-primary" id="go-board" href="/events/${event.id}">Go to the board</a></div></div>`;
  main.querySelector('h1').focus();
  main.querySelectorAll('[data-copy]').forEach(button => button.addEventListener('click', async () => {
    const kind = button.dataset.copy; const code = document.getElementById(`${kind}-link`);
    try {
      await navigator.clipboard.writeText(code.textContent);
      if (kind==='host') hostCopied = true;
      toast(`${kind==='host'?'Host':'Invite'} link copied`);
    } catch {
      const range = document.createRange(); range.selectNodeContents(code);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); code.focus();
      toast('Press Ctrl/⌘+C to copy', true);
      if (kind === 'host') code.addEventListener('copy', () => { hostCopied = true; }, { once:true });
    }
  }));
  main.querySelector('#go-board').addEventListener('click', e => { e.preventDefault(); navigate(`/events/${event.id}`); });
}
function notice(title, message, event) {
  main.innerHTML = `<div class="center"><div class="card share-card"><h1 tabindex="-1">${escape(title)}</h1><p class="muted">${escape(message)}</p>${event?`<p class="muted">${escape(event.title)} · ${escape(meta(event))}</p><a class="btn btn-secondary" href="/events/${event.id}/share">Back to share links</a>`:''}<a class="btn btn-primary" href="/">Start a new board</a></div></div>`;
  main.querySelector('h1').focus(); document.title = `Dishpatch — ${title}`;
}
async function render() {
  document.querySelector('#toast').hidden = true;
  const path = location.pathname;
  if (path === '/') return createScreen();
  const host = path.match(/^\/h\/([\w-]+)$/);
  if (host) {
    history.replaceState({}, '', '/');
    try { const data = await api(`/api/host-links/${host[1]}/session`, post({})); history.replaceState({}, '', `/events/${data.eventId}`); return render(); }
    catch (err) { return notice(err.status===404?'Nothing on this plate':'Couldn’t open your host link',err.status===404?"This board doesn't exist, was deleted, or you don't have access.":'Please check your connection and reopen the saved host link.'); }
  }
  const eventRoute = path.match(/^\/events\/([\w-]+)(\/share)?$/);
  if (eventRoute) {
    try {
      const data = await api(`/api/events/${eventRoute[1]}`);
      if (eventRoute[2]) return shareScreen(data);
      return notice('Your board is saved', 'You’re signed in as the host. The board screen will be available in a later feature.', data.event);
    } catch(err) {
      if (err.status!==404) return notice('Couldn’t load your board', 'Check your connection and refresh to try again.');
    }
  } else if (/^\/e\/[\w-]+$/.test(path)) return notice('Guest invitations', 'Joining a board will be available in a later feature. Keep this invite link for then.');
  notice('Nothing on this plate', "This board doesn't exist, was deleted, or you don't have access. Open the link the host sent you.");
}
render();
