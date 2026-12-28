import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, cleanSettings, LETTERS } from '../js/game.js';
import { PACKS } from '../js/categories.js';

function setup(names, settings = {}, opts = {}) {
  const g = createGame({ settings, ...opts });
  const ps = names.map(n => g.addPlayer(n));
  let now = 1000;
  g.start(now);
  const t = { g, ps, s: g.state, get now() { return now; }, wait(ms) { now += ms; g.tick(now); },
    cur: () => g.state.players[g.state.turn],
    open() { g.choose(this.cur().id, 0); return g.begin(this.cur().id, now); },
    pick(l, w) { return g.tap(this.cur().id, l, w, g.state.move, now); },
    done() { return g.done(this.cur().id, g.state.move, now); },
    tap(l, w) { const r = this.pick(l, w); if (r === 'ok' && g.state.settings.mode === 'say') this.done(); return r; } };
  t.open();
  return t;
}

test('tapping sinks the letter, scores, and passes the turn', () => {
  const t = setup(['Ana', 'Ben']);
  const a = t.cur();
  assert.equal(t.tap('b'), 'ok');
  assert.equal(t.s.sunk, 'B');
  assert.equal(a.score, 1);
  assert.notEqual(t.cur(), a);
  assert.equal(t.tap('B'), 'sunk');
  assert.equal(t.tap('?'), 'bad-letter');
  assert.equal(t.tap(''), 'bad-letter');
  assert.equal(t.tap('CD'), 'bad-letter');
  assert.equal(t.tap('Q'), 'bad-letter');
});

test('only the current swimmer can tap, and only for the current move', () => {
  const t = setup(['Ana', 'Ben']);
  const other = t.s.players.find(p => p !== t.cur());
  assert.equal(t.g.tap(other.id, 'A', '', t.s.move, t.now), 'not-now');
  assert.equal(t.g.tap(t.cur().id, 'A', '', t.s.move - 1, t.now), 'not-now');
});

test('a full lap costs a ring, and the last one afloat wins', () => {
  const t = setup(['Ana', 'Ben'], { rings: 1, lap: 6 });
  const loser = t.cur();
  t.wait(6001);
  assert.equal(t.s.phase, 'caught');
  assert.equal(loser.rings, 0);
  t.wait(4000);
  assert.equal(t.s.phase, 'over');
  assert.notEqual(t.s.news.id, loser.id);
});

test('losing a ring with some left starts a new round with every letter back', () => {
  const t = setup(['Ana', 'Ben', 'Cy'], { rings: 3, lap: 6 });
  t.tap('A');
  t.wait(6001); t.wait(4000);
  assert.equal(t.s.phase, 'draw');
  assert.equal(t.s.round, 2);
  assert.equal(t.s.sunk, '');
});

test('the drawer is offered two categories, picks one, then starts', () => {
  const g = createGame(); const a = g.addPlayer('Ana'), b = g.addPlayer('Ben');
  g.start(0);
  assert.equal(g.state.phase, 'draw');
  assert.equal(g.state.options.length, 2);
  assert.notEqual(g.state.options[0][0], g.state.options[1][0]);
  assert.equal(g.begin(a.id, 0), 'not-now');
  assert.equal(g.choose(b.id, 0), 'not-now');
  assert.equal(g.choose(a.id, 2), 'not-now');
  assert.equal(g.choose(a.id, 1), 'ok');
  assert.equal(g.state.category, g.state.options[1][0]);
  assert.equal(g.choose(a.id, 0), 'not-now');
  assert.equal(g.begin(b.id, 0), 'not-now');
  assert.equal(g.begin(a.id, 0), 'ok');
  assert.equal(g.state.players[g.state.turn], a);
  g.setOnline(a.id, false, 0);
  assert.equal(g.state.players[g.state.turn], b);
});

test('a sleepy or missing drawer never stalls an online room', () => {
  const g = createGame(); const a = g.addPlayer('Ana'); g.addPlayer('Ben');
  g.start(0); g.setOnline(a.id, false, 0);
  assert.notEqual(g.state.players[g.state.turn], a);
  g.tick(45001);
  assert.equal(g.state.phase, 'turn');
  assert.ok(g.state.category);
});

test('a turn lasts until the timer is tapped, and the letter can be changed', () => {
  const t = setup(['Ana', 'Ben'], { lap: 6 });
  const a = t.cur();
  assert.equal(t.done(), 'not-now');
  t.pick('A');
  assert.equal(t.cur(), a);
  t.pick('B');
  assert.equal(t.s.sunk, 'B');
  assert.equal(t.done(), 'ok');
  assert.equal(a.score, 1);
  assert.notEqual(t.cur(), a);
  t.pick('C');
  t.wait(6001);
  assert.equal(t.s.phase, 'caught');
  assert.equal(t.s.sunk, 'B');
});

test('typed mode checks the first letter and repeats', () => {
  const t = setup(['Ana', 'Ben'], { mode: 'type' });
  assert.equal(t.tap('A', 'banana'), 'bad-word');
  assert.equal(t.tap('A', 'a'), 'bad-word');
  assert.equal(t.tap('A', '  Apple '), 'ok');
  assert.equal(t.s.last.word, 'Apple');
  assert.equal(t.s.words[0], 'apple');
});

test('a successful vote gives the turn back on the time that was left', () => {
  const t = setup(['Ana', 'Ben', 'Cy'], { rings: 3, lap: 10 });
  const a = t.cur();
  t.wait(4000);
  t.tap('J');
  const [b, c] = t.s.players.filter(p => p !== a);
  t.wait(5000);
  t.pick('D');                                  // the next player has already picked
  assert.equal(t.g.challenge(a.id, t.now), 'not-now');
  assert.equal(t.g.challenge(b.id, t.now), 'ok');
  assert.equal(t.s.phase, 'vote');
  assert.equal(t.g.vote(b.id, false, t.now), 'not-now');      // not before the explanation
  assert.equal(t.g.explain(b.id, 'x', t.now), 'not-now');
  assert.equal(t.g.explain(a.id, 'because', t.now), 'ok');
  assert.equal(t.s.vote.reason, 'because');
  assert.equal(t.g.vote(a.id, true, t.now), 'not-now');
  t.g.vote(b.id, false, t.now);
  assert.equal(t.g.vote(b.id, false, t.now), 'not-now');
  t.g.vote(c.id, false, t.now);
  assert.equal(t.s.phase, 'turn');
  assert.equal(t.cur(), a);
  assert.equal(t.s.sunk, '');
  assert.deepEqual([a.rings, a.score], [3, 0]);
  assert.equal(t.s.deadline - t.now, 6000);
  t.tap('K');
  assert.equal(t.cur(), b);
});

test('with two players the challenger decides, online or on one device', () => {
  for (const local of [false, true]) {
    const t = setup(['Ana', 'Ben'], {}, { local });
    const a = t.cur();
    t.tap('A');
    const b = t.cur();
    assert.equal(t.g.challenge(b.id, t.now), 'ok');
    t.g.explain(a.id, '', t.now);
    assert.equal(t.g.vote(b.id, false, t.now), 'ok');
    assert.equal(t.s.phase, 'turn');
    assert.equal(t.cur(), a);
    assert.equal(t.s.sunk, '');
    assert.equal(a.rings, 3);
  }
});

test('a rejected typed word cannot be sent again', () => {
  const t = setup(['Ana', 'Ben'], { mode: 'type' });
  const a = t.cur();
  t.pick('A', 'asdf');
  const b = t.cur();
  t.g.challenge(b.id, t.now); t.g.explain(a.id, '', t.now); t.g.vote(b.id, false, t.now);
  assert.equal(t.pick('A', 'asdf'), 'repeat');
  assert.equal(t.pick('A', 'apple'), 'ok');
});

test('ties and silence keep the word, and the lap resumes instead of restarting', () => {
  const t = setup(['Ana', 'Ben', 'Cy'], { lap: 20 });
  const a = t.cur();
  t.tap('A');
  t.wait(15000);
  const b = t.cur(), c = t.s.players.find(p => p !== a && p !== b);
  t.g.challenge(b.id, t.now);
  t.g.explain(a.id, '', t.now);
  t.g.vote(b.id, false, t.now);
  t.g.vote(c.id, true, t.now);
  assert.equal(t.s.sunk, 'A');
  assert.equal(t.cur(), b);
  assert.equal(t.s.deadline - t.now, Math.round(20000 * .98) - 15000);
  t.tap('B');
  t.g.challenge(a.id, t.now);
  t.wait(40001);
  assert.equal(t.s.vote.stage, 'judge');
  t.wait(20001);
  assert.equal(t.s.phase, 'turn');
  assert.equal(t.s.sunk, 'AB');
});

test('sinking every letter is a clean sweep: a ring back and a faster shark', () => {
  const t = setup(['Ana', 'Ben'], { rings: 3 });
  t.s.players[0].rings = 2;
  for (const l of LETTERS) assert.equal(t.tap(l), 'ok');
  assert.equal(t.s.phase, 'sweep');
  assert.equal(t.s.players[0].rings, 3);
  t.wait(4000); t.open();
  assert.equal(t.s.lapMs, 9000);
});

test('leaving or dropping out on your turn hands the turn on', () => {
  for (let k = 0; k < 3; k++) {
    const t = setup(['Ana', 'Ben', 'Cy']);
    for (let j = 0; j < k; j++) t.tap(LETTERS[j]);
    const i = t.s.turn, next = t.s.players[(i + 1) % 3];
    t.g.removePlayer(t.cur().id, t.now);
    assert.equal(t.cur(), next);
    const last = t.s.players.find(p => p !== next);
    t.g.setOnline(next.id, false, t.now);
    assert.equal(t.cur(), last);
    t.g.removePlayer(next.id, t.now);
    assert.equal(t.s.phase, 'over');
    assert.equal(t.s.news.id, last.id);
  }
});

test('solo play runs until the rings are gone', () => {
  const t = setup(['Ana'], { rings: 1, lap: 6 });
  t.tap('A'); t.tap('B');
  assert.equal(t.s.phase, 'turn');
  t.wait(6001); t.wait(4000);
  assert.equal(t.s.phase, 'over');
  assert.equal(t.s.players[0].score, 2);
});

test('settings, names and the shared view are safe to trust', () => {
  assert.deepEqual(cleanSettings({ lap: 1, rings: 'x', packs: ['nope'], mode: 7 }), cleanSettings());
  assert.equal(cleanSettings({ packs: [], custom: ['  Cats\u0000 '] }).custom[0], 'Cats');
  const g = createGame();
  assert.equal(g.addPlayer('Sam').name, 'Sam');
  assert.equal(g.addPlayer('sam').name, 'sam 2');
  assert.equal(g.addPlayer('').name, 'Swimmer');
  for (let i = 0; i < 7; i++) assert.ok(g.addPlayer('x'));
  assert.equal(g.addPlayer('late'), null);
  assert.equal('words' in g.view(0), false);
});

test('categories: unique ids and no repeated prompts', () => {
  const all = PACKS.flatMap(p => p.items);
  assert.equal(new Set(PACKS.map(p => p.id)).size, PACKS.length);
  assert.equal(new Set(all.map(c => c.toLowerCase())).size, all.length);
  assert.ok(all.length > 400, `${all.length} prompts`);
});

test('an almost empty clock still leaves three seconds to answer again', () => {
  const t = setup(['Ana', 'Ben'], { lap: 10 });
  const a = t.cur();
  t.wait(9500); t.tap('A');
  const b = t.cur();
  t.g.challenge(b.id, t.now); t.g.explain(a.id, '', t.now); t.g.vote(b.id, false, t.now);
  assert.equal(t.s.deadline - t.now, 3000);
});

test('dropping out during a challenge never freezes it', () => {
  const t = setup(['Ana', 'Ben', 'Cy']);
  const a = t.cur();
  t.tap('A');
  const b = t.cur(), c = t.s.players.find(p => p !== a && p !== b);
  t.g.challenge(b.id, t.now);
  t.g.setOnline(a.id, false, t.now);
  assert.equal(t.s.vote.stage, 'judge');
  t.g.setOnline(b.id, false, t.now); t.g.setOnline(c.id, false, t.now);
  assert.equal(t.s.phase, 'turn');
});
