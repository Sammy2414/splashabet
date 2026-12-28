// Screens, input and sound. The host (or a single device) owns a game from
// game.js; guests only ever send wishes and draw the state they get back.
import { createGame, cleanSettings, defaults, cleanName, LETTERS, LAPS, RINGS } from './game.js';
import { PACKS } from './categories.js';
import { cleanCode, validCode, hostRoom, joinRoom } from './net.js';
import { unlock, setMuted, play } from './sound.js';

const $ = id => document.getElementById(id);
const COLORS = ['#c92f28', '#1263b8', '#7d36c4', '#0f7a3d', '#b82a72', '#a84f00', '#0b6b7c', '#5350c9', '#73492b', '#3b4c59'];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Inside a claude.ai preview the page may not reach other browsers.
const PREVIEW = 'claude' in window;
const SVG = 'http://www.w3.org/2000/svg';

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('splashabet.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('splashabet.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k === 'style' ? e.style.cssText = v : k in e ? e[k] = v : e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
function icon(name) {
  const s = document.createElementNS(SVG, 'svg'), u = document.createElementNS(SVG, 'use');
  u.setAttribute('href', '#' + name); s.setAttribute('aria-hidden', 'true'); s.append(u);
  return s;
}

// ---- state ----------------------------------------------------------------
let kind = 'home';            // home | local | host | guest
let game = null, net = null, me = 0, view = null, seenNews = 0, endsAt = 0, shownMove = -1, bannerKey = '';
let links = new Map();        // host only: connection -> { id, token }
let settings = cleanSettings(store.get('settings2', defaults()));
let scene = null, busy = false;

const local = () => kind === 'local';
const playerById = id => view?.players.find(p => p.id === id);
const myTurn = () => view?.phase === 'turn' && (local() || view.turn === me);
const timeLeft = () => Math.max(0, endsAt - performance.now());

const setHash = h => { if (!PREVIEW) history.replaceState(null, '', location.pathname + location.search + (h && '#' + h)); };

function show(screen) {
  document.body.dataset.screen = screen;
  for (const e of document.querySelectorAll('[data-on]')) e.hidden = !e.dataset.on.split(' ').includes(screen);
  if (screen !== 'game') { $('banner').hidden = $('draw').hidden = $('over').hidden = $('vote').hidden = true; bannerKey = ''; }
  measure();
}

// The camera frames whatever space the bars leave free.
function measure() {
  requestAnimationFrame(() => {
    if (!scene) return;
    const s = document.body.dataset.screen, box = id => $(id).getBoundingClientRect();
    if (s === 'home') scene.setInsets(box('title').bottom + 6, innerHeight - box('start').top + 8);
    else if (s === 'game') scene.setInsets(Math.max(box('turnline').bottom, box('hud').bottom) + 2, innerHeight - box('play').top + 4);
  });
}

// ---- sending wishes and applying state ------------------------------------
function act(m) {
  if (!view) return;
  if (kind === 'guest') return net.send(m);
  const id = local() ? view.turn : me;
  answer(perform(id, m), m);
  publish();
}
function perform(id, m) {
  const now = Date.now();
  switch (m.t) {
    case 'tap': return game.tap(id, m.letter, m.word, m.move, now);
    case 'choose': return game.choose(id, m.i);
    case 'begin': return game.begin(id, now);
    case 'done': return game.done(id, m.move, now);
    case 'challenge': return game.challenge(id, now);
    case 'explain': return game.explain(id, m.text, now);
    case 'vote': return game.vote(id, m.keep === true, now);
  }
}
function answer(why, m) {
  if (why === 'bad-word' || why === 'repeat') {
    say(why === 'repeat' ? 'Already said' : 'Wrong first letter');
    const f = $('wordform'); f.classList.remove('bad'); void f.offsetWidth; f.classList.add('bad');
    play('no');
  } else if (why === 'sunk') scene?.refuse(m.letter);
}
function publish() {
  const now = Date.now();
  if (kind === 'host') for (const [conn] of links) net.send(conn, { t: 'state', s: game.view(now) });
  apply(game.view(now));
}
setInterval(() => {
  if (!game) return;
  // Allow for the trip a remote player's tap has to make.
  const remote = kind === 'host' && game.state.phase === 'turn' && game.state.players[game.state.turn]?.id !== me;
  if (game.tick(Date.now() - (remote ? 400 : 0))) publish();
}, 80);

function apply(next) {
  const was = view;
  view = next;
  endsAt = performance.now() + next.left;
  if (next.phase === 'lobby') {
    seenNews = 0;
    if (document.body.dataset.screen !== 'lobby' && !local()) show('lobby');
    scene?.setSunk('');
    scene?.pick('');
    renderLobby();
    return;
  }
  if (document.body.dataset.screen !== 'game') { show('game'); seenNews = next.news?.n ?? 0; shownMove = -1; keepAwake(); }
  scene?.setSunk(next.sunk.replace(next.pending, ''));
  scene?.pick(next.pending);
  renderKeys();
  if (next.news && next.news.n !== seenNews) { seenNews = next.news.n; report(next.news); }
  if (next.phase === 'draw' && was?.round !== next.round) { say(''); dealt = false; }
  if (next.phase === 'draw' && next.category && !was?.category) play('round');
  if (next.phase === 'turn' && was?.phase === 'turn' && next.move !== was.move) play('splash');
  if (next.phase === 'turn' && next.move !== shownMove) {
    shownMove = next.move;
    $('word').value = '';
    scene?.arm('');
    if (myTurn() && !local()) { play('turn'); navigator.vibrate?.(60); }
    if (myTurn() && next.settings.mode === 'type' && matchMedia('(pointer: fine)').matches) setTimeout(() => $('word').focus(), 0);
  }
  renderGame();
}

function report(n) {
  const p = playerById(n.id), name = p ? (p.id === me && !local() ? 'You' : p.name) : 'Someone';
  switch (n.type) {
    case 'sink': say(`${name}: ${n.word || n.letter}`); if (view.pending) play('pick'); break;
    case 'caught': say(''); scene?.chomp(); play('gulp'); if (local() || n.id === me) navigator.vibrate?.([90, 60, 200]); break;
    case 'sweep': say(''); play('win'); break;
    case 'tossed': say(name === 'You' ? 'Challenged! Try again' : `${name} tries again`); play('no'); break;
    case 'kept': say('It counts'); break;
    case 'vote': play('vote'); break;
    case 'over': play('win'); scene?.party(); break;
  }
}
function say(text) { $('feed').replaceChildren(...(text ? [el('span', {}, text)] : [])); }

// ---- drawing the game -----------------------------------------------------
function rings(p) {
  const max = Math.max(view.settings.rings, p.rings);
  return Array.from({ length: max }, (_, i) => icon(i < p.rings ? 'ring' : 'gone'));
}
function renderGame() {
  const v = view, cur = playerById(v.turn), color = COLORS[cur?.color ?? 0], solo = v.players.length === 1;
  document.body.style.setProperty('--who', color);
  $('pack').textContent = v.pack;
  $('category').textContent = v.category;
  const mine = cur && (cur.id === me && !local());
  $('who').textContent = solo ? `${v.players[0].score} sunk` : mine ? 'Your turn' : cur ? `${cur.name}'s turn` : '';
  $('hud').classList.toggle('blank', v.phase === 'draw');
  $('turnline').hidden = v.phase === 'over';
  const typing = v.settings.mode === 'type' && myTurn();
  $('wordform').hidden = !typing;
  if (!typing && document.activeElement === $('word')) $('word').blur();

  $('swimmers').replaceChildren(...v.players.map(p => {
    const li = el('li', { style: `--c:${COLORS[p.color]}`, className: [p.id === v.turn && 'now', p.rings < 1 && 'out', !p.online && 'off'].filter(Boolean).join(' ') },
      el('b', {}, p.name + (p.id === me && !local() ? ' (you)' : '')),
      el('span', {}, ...(p.rings > 0 ? rings(p) : [el('em', {}, 'Out')]), ...(p.online ? [] : [el('em', {}, ' away')])));
    li.setAttribute('aria-label', `${p.name}: ${p.rings} rings`);
    return li;
  }));
  const now = $('swimmers').querySelector('.now');
  if (now) $('swimmers').scrollTo({ left: now.offsetLeft - $('swimmers').clientWidth / 2 + now.clientWidth / 2, behavior: calm ? 'auto' : 'smooth' });

  const last = v.last && playerById(v.last.id);
  const ask = v.phase === 'turn' && v.last?.open && last && !solo && (local() || v.last.id !== me);
  $('challenge').hidden = !ask;
  if (ask) $('challenge').textContent = `Challenge ${last.name}'s ${v.last.word || v.last.letter}`;
  // The timer sits in the middle. It ends your turn once a letter is down.
  const ready = myTurn() && !!v.pending;
  $('timer').hidden = !['turn', 'vote'].includes(v.phase);
  $('timer').disabled = !ready;
  $('hint').textContent = ready ? 'Done' : typing ? '' : myTurn() ? 'Pick a letter' : cur?.name ?? '';

  renderDraw();
  renderBanner();
  renderVote();
  renderOver();
  measure();
}

// Drawing a category: tap the deck, two cards flip over, pick one, announce it.
let dealt = false, drawKey = '';
function renderDraw() {
  const v = view, box = $('draw'), on = v.phase === 'draw';
  box.hidden = !on;
  if (!on) { drawKey = ''; return; }
  const p = playerById(v.turn), mine = local() || v.turn === me, solo = v.players.length === 1;
  const key = [v.round, v.turn, v.category, dealt].join();
  if (key === drawKey) return;
  drawKey = key;
  const name = solo ? '' : mine && !local() ? 'You' : p?.name;
  const title = t => el('h2', {}, t);
  if (v.category) box.replaceChildren(
    el('div', { className: 'chosen' }, el('small', {}, v.pack), el('strong', {}, v.category)),
    mine ? el('button', { id: 'go', className: 'go', onclick: () => act({ t: 'begin' }) }, 'Start') : title(`${name} starts`));
  else if (!mine) box.replaceChildren(title(`${name} is choosing`), el('div', { className: 'deck busy' }, el('i'), el('i'), el('i')));
  else if (!dealt) box.replaceChildren(
    title(name ? `${name} ${name === 'You' ? 'draw' : 'draws'}` : 'Draw'),
    el('button', { id: 'deck', className: 'deck', onclick() { dealt = true; play('deal'); renderDraw(); } }, el('i'), el('i'), el('i', {}, 'Draw')));
  else box.replaceChildren(title('Pick one'), el('div', { className: 'cards' }, ...v.options.map(([c, pack], i) =>
    el('button', { className: 'pick', onclick: () => act({ t: 'choose', i }) }, el('span', { className: 'back' }), el('span', { className: 'face' }, el('small', {}, pack), el('strong', {}, c))))));
}

function renderBanner() {
  const v = view, key = v.phase + v.round, b = $('banner');
  const on = ['caught', 'sweep'].includes(v.phase);
  b.hidden = !on;
  if (!on) { bannerKey = ''; return; }
  if (key === bannerKey) return;
  bannerKey = key;
  const p = playerById(v.turn), solo = v.players.length === 1, you = p?.id === me && !local();
  b.className = v.phase === 'caught' ? 'bad' : v.phase === 'sweep' ? 'good' : '';
  const box = el('div');
  if (v.phase === 'caught') {
    const left = p?.rings ?? 0;
    box.append(el('strong', {}, 'Gulp!'), left ? `${solo || you ? '' : p?.name + ': '}${left} ${left === 1 ? 'ring' : 'rings'} left` : solo ? 'No rings left' : you ? "You're out" : `${p?.name} is out`);
  } else box.append(el('strong', {}, 'Clean sweep!'), '+1 ring each. Faster shark.');
  b.replaceChildren(box);
}

function renderVote() {
  const v = view, on = v.phase === 'vote' && v.vote;
  $('vote').hidden = !on;
  if (!on) return;
  const p = playerById(v.last?.id), done = v.vote.yes.includes(me) || v.vote.no.includes(me);
  const what = v.last?.word ? `“${v.last.word}”` : v.last?.letter, owner = !local() && p?.id === me;
  const explaining = v.vote.stage === 'explain', typed = v.settings.mode === 'type' && !local();
  const speak = explaining && (local() || owner);
  $('votetitle').textContent = explaining ? (owner ? `Explain ${what}` : `${p?.name}, explain ${what}`)
    : v.last?.word ? `Does ${what} count?` : `Does ${owner ? 'your' : p?.name + "'s"} ${what} count?`;
  $('votetext').textContent = v.vote.reason ? `“${v.vote.reason}”` : v.category;
  if (speak && $('explain').hidden) { $('reason').value = ''; if (typed) setTimeout(() => $('reason').focus(), 0); }
  $('explain').hidden = !speak;
  $('reason').hidden = !typed;
  const may = !explaining && (local() || (v.vote.voters.includes(me) && !done));
  $('votebuttons').hidden = !may;
  const alone = v.vote.voters.length === 1;
  $('votecount').textContent = local() || explaining || (alone && may) ? '' : alone ? `${playerById(v.vote.voters[0])?.name} decides` : `${v.vote.yes.length + v.vote.no.length} of ${v.vote.voters.length} voted`;
}

function renderOver() {
  const v = view, on = v.phase === 'over';
  if ($('over').hidden === !on) return;
  $('over').hidden = !on;
  if (!on) return;
  const solo = v.players.length === 1, order = [...v.players].sort((a, b) => b.rings - a.rings || b.score - a.score), w = playerById(v.news.id) ?? order[0];
  document.body.style.setProperty('--who', COLORS[w.color]);
  if (solo) {
    const best = store.get('best', 0);
    $('overline').textContent = w.score > best ? 'New best' : `Best: ${best}`;
    if (w.score > best) store.set('best', w.score);
    $('winner').textContent = `${w.score} sunk`;
  } else {
    $('overline').textContent = '';
    $('winner').textContent = w.id === me && !local() ? 'You win!' : `${w.name} wins!`;
  }
  $('podium').replaceChildren(...(solo ? [] : order.map(p => el('li', { style: `--c:${COLORS[p.color]}` }, el('b', {}, p.name), `${p.score} sunk`))));
  $('again').hidden = kind === 'guest';
  $('overwait').textContent = kind === 'guest' ? 'Waiting for the host' : '';
}

// ---- lobby and setup ------------------------------------------------------
const packNames = ids => ids.length === PACKS.length ? 'all categories' : PACKS.filter(p => ids.includes(p.id)).map(p => p.name.toLowerCase()).join(', ');

function renderLobby() {
  const people = local() ? game.state.players : view.players, host = kind !== 'guest';
  $('room').hidden = local();
  $('code').textContent = net?.code ?? '';
  $('listtitle').textContent = `Players (${people.length})`;
  $('addform').hidden = !local() || people.length >= 10;
  $('list').replaceChildren(...people.map(p => {
    const li = el('li', { style: `--c:${COLORS[p.color]}`, className: p.online ? '' : 'off' }, p.name + (p.id === me && !local() ? ' (you)' : ''));
    if (local() || (kind === 'host' && p.id !== me)) {
      const x = el('button', { type: 'button', onclick: () => local() ? dropLocal(p.id) : kick(p.id) }, '×');
      x.setAttribute('aria-label', `Remove ${p.name}`);
      li.append(x);
    }
    return li;
  }));
  $('options').hidden = !host;
  const s = view?.settings;
  $('rules').hidden = host;
  if (!host) $('rules').textContent = `${s.lap} sec laps, ${s.rings} ${s.rings === 1 ? 'ring' : 'rings'}, ${s.mode === 'type' ? 'typed' : 'spoken'}. ${s.packs.length ? packNames(s.packs).replace(/^./, c => c.toUpperCase()) : ''}${s.custom ? ` +${s.custom} custom` : ''}`;
  $('begin').hidden = !host;
  $('begin').disabled = local() ? !people.length : people.filter(p => p.online).length < 2;
  $('begin').textContent = people.length === 1 && local() ? 'Play solo' : 'Start';
  $('waiting').textContent = host ? (local() ? (people.length ? '' : 'Add a player') : people.length < 2 ? 'Invite a friend to start' : '') : 'Waiting for the host';
}

function buildOptions() {
  const pick = (name, legend, values, label) => el('fieldset', {}, el('legend', {}, legend), el('div', { className: 'opts' },
    ...values.map(v => el('label', { className: 'o' }, el('input', { type: 'radio', name, value: v, checked: settings[name] === v }), label(v)))));
  const packs = el('fieldset', {}, el('legend', {}, 'Categories'), el('div', { className: 'opts' },
    ...PACKS.map(p => el('label', { className: 'o' }, el('input', { type: 'checkbox', name: 'packs', value: p.id, checked: settings.packs.includes(p.id) }), p.name))));
  const all = el('button', { type: 'button', className: 'link', onclick() {
    const boxes = [...packs.querySelectorAll('input')], on = !boxes.every(b => b.checked);
    boxes.forEach(b => { b.checked = on; });
    readOptions();
  } }, 'All / none');
  packs.append(all);
  const own = el('fieldset', {}, el('legend', {}, 'Your own, one per line'),
    el('textarea', { id: 'custom', value: settings.custom.join('\n'), placeholder: 'Things in our group chat\nPlaces we have been together' }));
  own.querySelector('textarea').setAttribute('aria-label', 'Your own categories, one per line');
  $('options').replaceChildren(
    pick('mode', 'Answers', ['say', 'type'], v => v === 'say' ? 'Say it' : 'Type it'),
    pick('lap', 'Shark lap', LAPS, v => `${v} sec`),
    pick('rings', 'Rings', RINGS, String),
    packs, own);
}
function readOptions() {
  const f = new FormData($('options'));
  settings = cleanSettings({ lap: +f.get('lap'), rings: +f.get('rings'), mode: f.get('mode'), packs: f.getAll('packs'), custom: $('custom').value.split('\n') });
  store.set('settings2', settings);
  game?.configure(settings);
  if (kind === 'host') publish();
}
$('options').addEventListener('input', readOptions);
$('options').addEventListener('submit', e => e.preventDefault());

// ---- one device -----------------------------------------------------------
function openLocal() {
  kind = 'local'; me = 0; view = null;
  game = createGame({ local: true, settings });
  const names = store.get('crew', []);
  for (const n of names.length ? names : [cleanName($('name').value)]) game.addPlayer(n);
  buildOptions(); show('setup'); renderLobby();
}
const saveCrew = () => store.set('crew', game.state.players.map(p => p.name));
function dropLocal(id) { game.removePlayer(id, Date.now()); saveCrew(); renderLobby(); }
$('addform').addEventListener('submit', e => {
  e.preventDefault();
  if (!$('addname').value.trim()) return;
  game.addPlayer($('addname').value);
  $('addname').value = ''; $('addname').focus();
  saveCrew(); renderLobby();
});

// ---- rooms ----------------------------------------------------------------
const problem = e => e?.type === 'full' ? 'Room full (10 max)'
  : e?.type === 'peer-unavailable' || e?.type === 'bye' ? 'Room not found. Check the code.'
  : e?.type === 'browser-incompatible' ? 'Browser not supported. Try Chrome or Safari.'
  : e?.message === 'timeout' ? "Couldn't connect. Try another network."
  : "Couldn't connect. Check your internet.";

function myName() {
  const n = cleanName($('name').value);
  store.set('name', $('name').value.trim());
  return n;
}
async function openRoom() {
  if (busy) return;
  busy = true; $('create').disabled = true; $('homenote').textContent = 'Opening…'; measure();
  try {
    const g = createGame({ settings }), mine = g.addPlayer(myName());
    links = new Map();
    net = await hostRoom({ onMessage: fromGuest, onLeave: guestLeft });
    kind = 'host'; game = g; me = mine.id;
    setHash(net.code);
    $('homenote').textContent = '';
    buildOptions(); publish();
  } catch (e) { $('homenote').textContent = problem(e); }
  busy = false; $('create').disabled = false; measure();
}
function fromGuest(conn, m) {
  if (!game) return;
  const now = Date.now(), link = links.get(conn);
  if (m.t === 'join' && !link) {
    const token = String(m.token ?? '').slice(0, 64);
    let id = 0;
    for (const [c, l] of links) if (token && l.token === token) { id = l.id; links.delete(c); net.drop(c); }
    if (!id && token && away.has(token)) id = away.get(token);
    if (id && !game.state.players.some(p => p.id === id)) id = 0;
    if (id) game.setOnline(id, true, now);
    else {
      const p = game.addPlayer(m.name);
      if (!p) { net.send(conn, { t: 'full' }); return setTimeout(() => net?.drop?.(conn), 300); }
      id = p.id;
    }
    away.delete(token);
    links.set(conn, { id, token });
    net.send(conn, { t: 'welcome', id });
    return publish();
  }
  if (!link) return;
  if (m.t === 'leave') { links.delete(conn); game.removePlayer(link.id, now); return publish(); }
  const why = perform(link.id, m);
  if (why && why !== 'ok' && why !== 'not-now') net.send(conn, { t: 'no', why, letter: String(m.letter ?? '').slice(0, 1) });
  if (why === 'ok') publish();
}
const away = new Map();       // token -> id, so a dropped friend gets their place back
function guestLeft(conn) {
  const link = links.get(conn);
  links.delete(conn);
  if (!link || !game) return;
  away.set(link.token, link.id);
  if (game.state.phase === 'lobby') game.removePlayer(link.id, Date.now());
  else game.setOnline(link.id, false, Date.now());
  publish();
}
function kick(id) {
  for (const [conn, l] of links) if (l.id === id) { links.delete(conn); net.send(conn, { t: 'kicked' }); setTimeout(() => net?.drop?.(conn), 300); }
  game.removePlayer(id, Date.now());
  publish();
}

async function enterRoom(code) {
  if (busy) return;
  if (!validCode(code)) { $('joinnote').textContent = 'Codes are 5 letters, no vowels.'; return; }
  busy = true; $('joingo').disabled = true; $('joinnote').textContent = 'Joining…';
  let token;
  try { token = sessionStorage.getItem('splash.' + code); } catch { /* fine */ }
  if (!token) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    try { sessionStorage.setItem('splash.' + code, token); } catch { /* fine */ }
  }
  const name = myName();
  try {
    const n = await joinRoom(code, {
      hello: () => ({ t: 'join', name, token }),
      onStatus: s => say(s === 'lost' ? 'Reconnecting…' : 'Reconnected'),
      onEnd: () => goHome('Connection lost'),
      onMessage(m) {
        if (m?.t === 'welcome') me = m.id;
        else if (m?.t === 'state') { if (kind === 'home') kind = 'guest'; if (kind === 'guest') apply(m.s); }
        else if (m?.t === 'no') answer(m.why, m);
        else if (m?.t === 'kicked') goHome('Removed by the host');
        else if (m?.t === 'bye') goHome('Room closed');
      },
    });
    if (!$('joinbox').open) {                 // they pressed Cancel while we were connecting
      n.send({ t: 'leave' }); n.close(); busy = false; $('joingo').disabled = false;
      return;
    }
    net = Object.assign(n, { code });
    $('code').textContent = code;
    setHash(code);
    $('joinnote').textContent = '';
    $('joinbox').close();
  } catch (e) { $('joinnote').textContent = problem(e); }
  busy = false; $('joingo').disabled = false;
}

function goHome(note = '') {
  if (kind === 'guest') net?.send({ t: 'leave' });
  net?.close();
  net = game = view = null; kind = 'home'; me = 0; links = new Map(); away.clear(); seenNews = 0;
  setHash('');
  $('joinbox').close();
  plainHome();
  $('homenote').textContent = note;
  document.body.style.removeProperty('--who');
  scene?.setSunk('');
  scene?.pick('');
  scene?.arm('');
  show('home');
}

// ---- buttons --------------------------------------------------------------
const ask = (title, text) => new Promise(ok => {
  $('suretitle').textContent = title; $('suretext').textContent = text;
  const d = $('sure'); d.returnValue = 'no'; d.onclose = () => ok(d.returnValue === 'go'); d.showModal();
});
$('create').onclick = openRoom;
$('codein').oninput = e => { e.target.value = cleanCode(e.target.value); };
$('joinbox').querySelector('form').addEventListener('submit', e => { if (e.submitter?.value !== 'no') { e.preventDefault(); enterRoom(cleanCode($('codein').value)); } });
$('onedevice').onclick = openLocal;
$('name').oninput = () => store.set('name', $('name').value.trim());
$('begin').onclick = () => { if (game?.start(Date.now())) publish(); };
$('again').onclick = () => {
  if (local()) { game.toLobby(); view = null; show('setup'); renderLobby(); scene?.setSunk(''); return; }
  for (const p of [...game.state.players]) if (!p.online) game.removePlayer(p.id, Date.now());
  game.toLobby(); publish();
};
$('home2').onclick = () => goHome();
$('leave').onclick = async () => {
  const s = document.body.dataset.screen;
  if (s === 'setup') return goHome();
  if (await ask('Leave?', kind === 'host' ? 'This closes the room for everyone.' : '')) goHome();
};
$('help').onclick = () => $('howto').showModal();
$('challenge').onclick = () => act({ t: 'challenge' });
$('timer').onclick = finish;
$('explain').addEventListener('submit', e => { e.preventDefault(); act({ t: 'explain', text: $('reason').hidden ? '' : $('reason').value }); });
$('keep').onclick = () => act({ t: 'vote', keep: true });
$('toss').onclick = () => act({ t: 'vote', keep: false });
$('invite').onclick = async () => {
  const url = location.href.split('#')[0] + '#' + net.code, b = $('invite');
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Splashabet', text: `Join my Splashabet room: ${net.code}`, url });
    else { await navigator.clipboard.writeText(url); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy link'; }, 1800); }
  } catch (e) { if (e.name !== 'AbortError') b.textContent = 'Share the code'; }
};
function sound(on) { setMuted(!on); $('sound').setAttribute('aria-pressed', on); store.set('sound', on); }
$('sound').onclick = () => sound($('sound').getAttribute('aria-pressed') !== 'true');
addEventListener('pointerdown', unlock, { capture: true });
addEventListener('keydown', unlock, { capture: true });
addEventListener('beforeunload', e => { if (kind === 'host' && view?.players.length > 1) e.preventDefault(); });
addEventListener('resize', measure);
addEventListener('hashchange', () => { const c = cleanCode(location.hash); if (kind === 'home' && validCode(c)) invited(c); });

// ---- tapping letters ------------------------------------------------------
let toy = '';
function tapped(letter) {
  if (kind === 'home') {
    // On the front page the raft is just a toy.
    toy += letter; scene?.setSunk(toy); play('splash');
    setTimeout(() => { toy = toy.replace(letter, ''); if (kind === 'home') scene?.setSunk(toy); }, 1600);
    return;
  }
  if (document.body.dataset.screen !== 'game' || !myTurn()) return;
  if (letter === view.pending) return;
  if (view.sunk.includes(letter)) { scene?.refuse(letter); return play('no'); }
  if (view.settings.mode === 'type') { const w = $('word'); w.value = letter; w.focus(); scene?.arm(letter); return; }
  act({ t: 'tap', letter, move: view.move });
}
function finish() { if (myTurn() && view.pending) act({ t: 'done', move: view.move }); }
$('wordform').addEventListener('submit', e => {
  e.preventDefault();
  const word = $('word').value.trim(), letter = word[0]?.toUpperCase() ?? '';
  if (!myTurn()) return;
  if (/[QUVXYZ]/.test(letter)) { say(`No ${letter} in this game`); return play('no'); }
  if (word.length < 2 || !LETTERS.includes(letter)) return answer('bad-word', {});
  if (view.sunk.includes(letter)) { say(`${letter} is gone`); scene?.refuse(letter); return play('no'); }
  act({ t: 'tap', letter, word, move: view.move });
});
$('word').addEventListener('input', e => scene?.arm(e.target.value.trim()[0]?.toUpperCase()));
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.matches?.('input,textarea') || document.querySelector('dialog[open]')) return;
  if (e.key === 'Enter' && !e.target.closest?.('button')) return finish();
  const k = e.key.toUpperCase();
  if (k.length !== 1 || !LETTERS.includes(k)) return;
  if (view?.settings.mode === 'type' && myTurn()) return $('word').focus();
  tapped(k);
});

// Plain buttons stand in when the browser has no 3D.
function renderKeys() {
  if (scene || !view) return;
  $('keys').hidden = false;
  $('keys').replaceChildren(...[...LETTERS].map(l => el('button', { disabled: view.sunk.includes(l) && l !== view.pending, className: l === view.pending ? 'picked' : '', onclick: () => tapped(l) }, l)));
}

// ---- clock ----------------------------------------------------------------
let ticked = 0, midKey = '';
// Keep the Challenge button on the island, whatever the camera does.
function placeMiddle() {
  const [x, y, u] = scene?.middle() ?? [innerWidth / 2, innerHeight - 160, 20], key = [x, y, u].map(Math.round).join();
  if (key === midKey) return;
  midKey = key;
  $('mid').style.cssText = `left:${x}px;top:${y}px;--u:${u}px`;
}
function clock(t) {
  requestAnimationFrame(clock);
  const v = view, s = $('secs');
  placeMiddle();
  if (!v || document.body.dataset.screen !== 'game') { scene?.setLap(t / 26000 % 1, false); return; }
  let f = 0, left = 0;
  if (v.phase === 'turn') left = timeLeft();
  else if (v.phase === 'vote') left = v.vote?.left ?? 0;
  if (v.phase === 'turn' || v.phase === 'vote') f = Math.min(1, 1 - left / v.lapMs);
  if (v.phase === 'caught') f = .999;
  const n = Math.ceil(left / 1000), text = v.phase === 'over' || v.phase === 'sweep' ? '' : String(n);
  if (s.textContent !== text) s.textContent = text;
  s.classList.toggle('hot', v.phase === 'turn' && left < 3000);
  if (v.phase === 'turn' && left < 3000 && n !== ticked) { ticked = n; if (n > 0) play('tick'); }
  if (left >= 3000) ticked = 0;
  scene?.setLap(f, true, COLORS[playerById(v.turn)?.color ?? 0]);
}

let lock;
async function keepAwake() { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && view && lock?.released) keepAwake(); });

// ---- start ----------------------------------------------------------------
function plainHome() {
  $('codein').value = '';
  $('create').classList.add('go'); $('join').classList.remove('go');
  $('join').textContent = 'Join room';
  $('join').onclick = () => { $('joinnote').textContent = ''; $('joinbox').showModal(); $('codein').focus(); };
}
function invited(code) {
  $('codein').value = code;
  $('homenote').textContent = '';
  $('join').classList.add('go'); $('create').classList.remove('go');
  $('join').textContent = `Join ${code}`;
  $('join').onclick = () => { $('joinnote').textContent = ''; $('joinbox').showModal(); enterRoom(code); };
  measure();
}
$('name').value = store.get('name', '');
plainHome();
sound(store.get('sound', true));
if (PREVIEW) {
  $('create').hidden = $('join').hidden = true;
  $('onedevice').classList.add('go');
  $('onedevice').textContent = 'Play';
  $('homenote').textContent = 'Online rooms need the website.';
} else {
  const c = cleanCode(location.hash);
  if (validCode(c)) invited(c);
}
show('home');
try {
  const { createScene } = await import('./scene.js');
  scene = createScene($('lagoon'), { onTap: tapped, calm });
  if (view) { scene.setSunk(view.sunk.replace(view.pending, '')); scene.pick(view.pending); }
} catch (e) {
  console.error(e);
  $('lagoon').hidden = true;
  renderKeys();
}
measure();
document.fonts?.ready.then(measure);
requestAnimationFrame(clock);
export const debug = { where: ch => scene?.where(ch) };
