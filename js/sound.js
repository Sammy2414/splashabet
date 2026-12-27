// Every sound is synthesised here, so there are no audio files to load.
let ctx, out, noise, muted = false;

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  out = ctx.createGain(); out.gain.value = .5; out.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export const setMuted = m => { muted = m; };

function tone(type, from, to, dur, vol, at = 0) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + .05);
}
function hiss(from, to, dur, vol, at = 0) {
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise; f.type = 'bandpass'; f.Q.value = .8;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  s.connect(f).connect(g).connect(out); s.start(t, Math.random() * .4, dur + .05);
}
const SOUNDS = {
  splash() { tone('sine', 420, 110, .16, .5); hiss(2400, 380, .42, .55); },
  turn() { tone('triangle', 520, 520, .12, .3); tone('triangle', 780, 780, .2, .3, .1); },
  tick() { tone('square', 900, 700, .05, .09); },
  no() { tone('sawtooth', 190, 130, .2, .16); },
  gulp() { hiss(500, 1600, .3, .5); tone('sine', 300, 55, .5, .8, .22); hiss(1800, 200, .7, .6, .3); },
  pick() { tone('sine', 480, 820, .11, .4); tone('sine', 960, 1240, .1, .14, .05); },
  pass() { tone('sine', 500, 900, .18, .25); },
  deal() { hiss(3000, 900, .12, .4); hiss(3000, 900, .12, .4, .16); tone('sine', 700, 1100, .12, .2, .45); },
  round() { tone('triangle', 390, 390, .14, .25); tone('triangle', 585, 585, .14, .25, .13); tone('triangle', 490, 490, .22, .25, .26); },
  vote() { tone('triangle', 660, 640, .16, .3); tone('triangle', 520, 500, .22, .3, .15); },
  win() { [440, 554, 659, 831, 1109].forEach((f, i) => tone('triangle', f, f, .32, .3, i * .12)); hiss(900, 3000, .8, .2, .5); },
};
export function play(name) {
  if (!ctx || muted || ctx.state !== 'running') return;
  try { SOUNDS[name](); } catch { /* sound is never worth an error */ }
}
