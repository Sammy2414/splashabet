// The rules of Splashabet. No DOM, no network, no clock of its own: whoever
// hosts the game passes in `now`, which also makes the rules easy to test.
import { PACKS } from './categories.js';

export const LETTERS = 'ABCDEFGHIJKLMNOPRSTW';   // the ones that start plenty of words
export const PEARLS = 'IJKNO';           // hard letters carry a pearl
export const MAX_PLAYERS = 10;
export const MAX_PEARLS = 3;
export const LAPS = [6, 8, 10, 15, 20];
export const RINGS = [1, 2, 3, 5];
const T = { ready: 4200, caught: 3600, sweep: 3400, vote: 15000 };

export const defaults = () => ({ lap: 10, rings: 3, mode: 'say', packs: PACKS.map(p => p.id), custom: [] });

const clean = (v, max) => String(v ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, max);
export const cleanName = v => clean(v, 14) || 'Swimmer';

// Settings can arrive from storage, so nothing in them is trusted.
export function cleanSettings(s = {}) {
  const d = defaults();
  const packs = Array.isArray(s.packs) ? d.packs.filter(id => s.packs.includes(id)) : d.packs;
  const custom = (Array.isArray(s.custom) ? s.custom : []).map(c => clean(c, 60)).filter(Boolean).slice(0, 100);
  return {
    lap: LAPS.includes(s.lap) ? s.lap : d.lap,
    rings: RINGS.includes(s.rings) ? s.rings : d.rings,
    mode: s.mode === 'type' ? 'type' : 'say',
    packs: packs.length || custom.length ? packs : d.packs,
    custom,
  };
}

export function createGame({ local = false, settings } = {}, random = Math.random) {
  const g = {
    local, phase: 'lobby', settings: cleanSettings(settings), players: [], turn: -1, move: 0, round: 0,
    category: '', pack: '', sunk: '', words: [], last: null, deadline: 0, lapMs: 0, vote: null, news: null, sweeps: 0,
  };
  let deck = [], nextId = 1, starter = 0;

  const get = id => g.players.find(p => p.id === id);
  const alive = () => g.players.filter(p => p.rings > 0);
  const current = () => g.players[g.turn];

  function addPlayer(name) {
    if (g.players.length >= MAX_PLAYERS) return null;
    name = cleanName(name);
    const taken = n => g.players.some(p => p.name.toLowerCase() === n.toLowerCase());
    for (let i = 2, base = name.slice(0, 11); taken(name); i++) name = `${base} ${i}`;
    let color = 0;
    while (g.players.some(p => p.color === color)) color++;
    const p = { id: nextId++, name, color, rings: 0, pearls: 0, score: 0, online: true };
    g.players.push(p);
    return p;
  }

  function removePlayer(id, now) {
    const i = g.players.findIndex(p => p.id === id);
    if (i < 0) return;
    const mine = i === g.turn, playing = g.phase !== 'lobby' && g.phase !== 'over';
    g.players.splice(i, 1);
    if (i <= g.turn) g.turn--;                // so advance() lands on the next in line
    if (g.last?.id === id) g.last = null;
    if (!playing) return;
    if (finished()) return end(now);
    if (mine && g.phase !== 'caught' && g.phase !== 'sweep') advance();
    if (g.phase === 'vote') closeVote(now, false);
    else if (mine && g.phase === 'turn') startLap(now);
  }

  function setOnline(id, on, now) {
    const p = get(id);
    if (!p || p.online === on) return;
    p.online = on;
    if (!on && g.phase === 'turn' && current() === p) { advance(); startLap(now); }
    if (!on && g.phase === 'vote') tally(now);
  }

  function draw() {
    if (!deck.length) {
      for (const p of PACKS) if (g.settings.packs.includes(p.id)) for (const c of p.items) deck.push([c, p.name]);
      for (const c of g.settings.custom) deck.push([c, 'Your own']);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
    }
    [g.category, g.pack] = deck.pop();
  }

  const solo = () => g.players.length === 1;
  const finished = () => alive().length < (g.solo ? 1 : 2);

  function start(now) {
    if (g.phase !== 'lobby' && g.phase !== 'over') return false;
    if (!g.players.length) return false;
    g.solo = solo();
    deck = [];
    g.round = g.sweeps = 0;
    for (const p of g.players) Object.assign(p, { rings: g.settings.rings, pearls: 1, score: 0 });
    g.turn = (starter++ % g.players.length) - 1;
    advance();
    newRound(now);
    return true;
  }

  function newRound(now) {
    g.round++;
    draw();
    Object.assign(g, { sunk: '', words: [], last: null, vote: null, phase: 'ready', deadline: now + T.ready });
  }

  // Next swimmer who still has a ring, preferring those who are connected.
  function advance() {
    const n = g.players.length;
    for (const ok of [p => p.rings > 0 && p.online, p => p.rings > 0])
      for (let k = 1; k <= n; k++) {
        const i = (g.turn + k + n) % n;
        if (ok(g.players[i])) { g.turn = i; return; }
      }
  }

  function startLap(now) {
    // The shark gets hungrier as the raft empties, and after every clean sweep.
    const speed = Math.max(.5, .98 ** g.sunk.length * .9 ** g.sweeps);
    g.lapMs = Math.round(g.settings.lap * 1000 * speed);
    g.move++;
    g.phase = 'turn';
    g.deadline = now + g.lapMs;
  }

  function end(now) {
    const best = [...g.players].sort((a, b) => b.rings - a.rings || b.score - a.score);
    g.phase = 'over';
    g.deadline = 0;
    g.vote = null;
    g.news = { type: 'over', id: best[0]?.id ?? 0, n: ++seq };
  }

  let seq = 0;
  const tell = (type, more) => { g.news = { type, n: ++seq, ...more }; };

  function tap(id, letter, word, move, now) {
    const p = current();
    if (g.phase !== 'turn' || !p || p.id !== id || move !== g.move) return 'not-now';
    letter = String(letter ?? '').toUpperCase();
    if (letter.length !== 1 || !LETTERS.includes(letter)) return 'bad-letter';
    if (g.sunk.includes(letter)) return 'sunk';
    word = clean(word, 40);
    if (g.settings.mode === 'type') {
      if (word.length < 2 || word[0].toUpperCase() !== letter) return 'bad-word';
      if (g.words.includes(word.toLowerCase())) return 'repeat';
      g.words.push(word.toLowerCase());
    } else word = '';
    g.sunk += letter;
    p.score++;
    const pearl = PEARLS.includes(letter) && p.pearls < MAX_PEARLS;
    if (pearl) p.pearls++;
    g.last = { id, letter, word, pearl, open: true };
    tell('sink', { id, letter, word, pearl });
    if (g.sunk.length === LETTERS.length) {
      g.sweeps++;
      for (const q of alive()) q.rings = Math.min(g.settings.rings, q.rings + 1);
      g.phase = 'sweep';
      g.deadline = now + T.sweep;
      tell('sweep', { id });
      return 'ok';
    }
    advance();
    startLap(now);
    return 'ok';
  }

  function pass(id, move, now) {
    const p = current();
    if (g.phase !== 'turn' || p?.id !== id || move !== g.move || p.pearls < 1) return 'not-now';
    p.pearls--;
    g.last = null;
    tell('pass', { id });
    advance();
    startLap(now);
    return 'ok';
  }

  // Anyone but the last tapper may question the last word. Everyone else
  // votes; with only two swimmers the tapper votes too, and a tie keeps it.
  function challenge(id, now) {
    if (g.phase !== 'turn' || !g.last?.open || g.solo) return 'not-now';
    if (!g.local && (g.last.id === id || !get(id)?.online)) return 'not-now';
    let voters = g.players.filter(p => p.online && p.id !== g.last.id).map(p => p.id);
    if (voters.length < 2 && get(g.last.id)?.online) voters.push(g.last.id);
    g.last.open = false;
    g.vote = { by: g.local ? 0 : id, voters, yes: [], no: [], left: Math.max(0, g.deadline - now) };
    g.phase = 'vote';
    g.deadline = g.local ? 0 : now + T.vote;
    tell('vote', { id });
    return 'ok';
  }

  function vote(id, keep, now) {
    const v = g.vote;
    if (g.phase !== 'vote' || !v) return 'not-now';
    if (g.local) { closeVote(now, !keep); return 'ok'; }
    if (!v.voters.includes(id) || v.yes.includes(id) || v.no.includes(id)) return 'not-now';
    (keep ? v.yes : v.no).push(id);
    tally(now);
    return 'ok';
  }

  function tally(now, force) {
    const v = g.vote;
    const waiting = v.voters.some(id => get(id)?.online && !v.yes.includes(id) && !v.no.includes(id));
    if (force || !waiting) closeVote(now, v.no.length > v.yes.length);
  }

  function closeVote(now, tossed) {
    const { left } = g.vote;
    const p = g.last && get(g.last.id);
    g.vote = null;
    if (tossed && p) {
      const { letter, word, pearl } = g.last;
      g.sunk = g.sunk.replace(letter, '');
      g.words = g.words.filter(w => w !== word.toLowerCase());
      p.score--;
      if (pearl) p.pearls = Math.max(0, p.pearls - 1);
      p.rings--;
      tell('tossed', { id: p.id, letter });
      if (finished()) return end(now);
    } else tell('kept', { id: p?.id ?? 0 });
    g.last = null;
    if (!(current()?.rings > 0 && current().online)) { advance(); return startLap(now); }
    // Resume the same lap, so questioning a word never buys a fresh clock.
    g.phase = 'turn';
    g.deadline = now + Math.min(g.lapMs, left + 1500);
  }

  function skipCategory(now) {
    if (g.phase !== 'turn' && g.phase !== 'ready') return 'not-now';
    tell('skip', {});
    newRound(now);
    return 'ok';
  }

  // Returns true when something changed and everyone needs the new state.
  function tick(now) {
    if (!g.deadline || now < g.deadline) return false;
    if (g.phase === 'ready') startLap(now);
    else if (g.phase === 'turn') {
      const p = current();
      p.rings--;
      g.last = null;
      g.phase = 'caught';
      g.deadline = now + T.caught;
      tell('caught', { id: p.id, out: p.rings < 1 });
    } else if (g.phase === 'caught') {
      if (finished()) end(now); else { advance(); newRound(now); }
    } else if (g.phase === 'sweep') { advance(); newRound(now); }
    else if (g.phase === 'vote') tally(now, true);
    return true;
  }

  function toLobby() {
    g.phase = 'lobby';
    g.deadline = 0;
    g.sunk = '';
    g.last = g.vote = g.news = null;
  }

  // What everyone may see. Clocks differ between devices, so send time left.
  function view(now) {
    const { words, deadline, turn, settings, ...rest } = g;
    return structuredClone({ ...rest, settings: { ...settings, custom: settings.custom.length }, turn: current()?.id ?? 0, left: deadline ? Math.max(0, deadline - now) : 0 });
  }

  return {
    state: g, addPlayer, removePlayer, setOnline, start, tap, pass, challenge, vote, skipCategory, tick, toLobby, view,
    configure(s) { if (g.phase === 'lobby' || g.phase === 'over') g.settings = cleanSettings(s); },
  };
}
