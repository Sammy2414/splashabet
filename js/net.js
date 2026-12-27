// Rooms. The host's browser runs the game; everyone else connects to it.
import { PEER_OPTIONS } from './config.js';

const PREFIX = 'splashabet-v1-';
const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';     // no vowels, so codes never spell anything
const QUIET = 12000, BEAT = 3000;

export const cleanCode = s => String(s ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
export const validCode = s => s.length === 5 && [...s].every(c => ALPHABET.includes(c));
const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(5)), n => ALPHABET[n % ALPHABET.length]).join('');

let loading;
function loadPeer() {
  return loading ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/peerjs.min.js', import.meta.url);
    s.onload = () => ok(window.Peer);
    s.onerror = () => { loading = null; fail(new Error('offline')); };
    document.head.append(s);
  });
}

// Phones pause pages in the background, which drops the introduction server.
function keepListed(peer) {
  const again = () => { if (peer.disconnected && !peer.destroyed) try { peer.reconnect(); } catch { /* next try */ } };
  const timer = setInterval(again, 4000);
  const wake = () => { if (!document.hidden) again(); };
  document.addEventListener('visibilitychange', wake);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', wake); };
}

export async function hostRoom({ onJoin, onMessage, onLeave }) {
  const Peer = await loadPeer();
  const links = new Map();
  let peer, code, closed = false;
  for (let attempt = 0; ; attempt++) {
    code = newCode();
    peer = new Peer(PREFIX + code, { debug: 0, ...PEER_OPTIONS });
    try {
      await new Promise((ok, fail) => {
        const timer = setTimeout(() => fail(new Error('timeout')), 15000);
        peer.once('open', () => { clearTimeout(timer); ok(); });
        peer.once('error', e => { clearTimeout(timer); fail(e); });
      });
      break;
    } catch (e) {
      peer.destroy();
      if (e.type !== 'unavailable-id' || attempt > 4) throw e;
    }
  }
  peer.on('error', () => { /* one guest's failure must not end the room */ });
  const drop = conn => { if (links.delete(conn)) { onLeave(conn); conn.close(); } };
  peer.on('connection', conn => {
    if (closed || links.size > 24) return conn.close();
    conn.on('open', () => { if (closed) return conn.close(); links.set(conn, Date.now()); onJoin?.(conn); });
    conn.on('data', m => {
      if (!links.has(conn) || !m || typeof m !== 'object') return;
      links.set(conn, Date.now());
      if (m.t === 'ping') conn.send({ t: 'pong' }); else onMessage(conn, m);
    });
    conn.on('close', () => drop(conn));
    conn.on('error', () => drop(conn));
  });
  const stopListing = keepListed(peer);
  const timer = setInterval(() => { for (const [c, seen] of links) if (Date.now() - seen > QUIET) drop(c); }, BEAT);
  return {
    code, drop,
    send(conn, m) { if (conn.open) conn.send(m); },
    close() {
      closed = true;
      for (const c of links.keys()) if (c.open) c.send({ t: 'bye' });
      clearInterval(timer); stopListing();
      peer.disconnect();                      // off the list now; goodbyes still go out
      setTimeout(() => peer.destroy(), 250);
    },
  };
}

// Resolves once the host has said welcome. Later drops are retried quietly before giving up.
export async function joinRoom(code, { hello, onMessage, onStatus, onEnd }) {
  const Peer = await loadPeer();
  let peer, conn, over = false, beat, seen = 0;

  const connect = () => new Promise((ok, fail) => {
    peer?.destroy();
    peer = new Peer({ debug: 0, ...PEER_OPTIONS });
    const timer = setTimeout(() => fail(new Error('timeout')), 15000);
    const lose = e => { clearTimeout(timer); fail(e); };
    peer.once('error', lose);
    peer.once('open', () => {
      const c = conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      c.on('open', () => { seen = Date.now(); c.send(hello()); });
      let welcome = false;
      c.on('data', m => {
        if (c !== conn || over || !m) return;
        seen = Date.now();
        if (!welcome && (m.t === 'full' || m.t === 'bye')) return lose({ type: m.t });
        if (m.t !== 'pong') onMessage(m);
        if (m.t === 'welcome') { welcome = true; clearTimeout(timer); ok(); }
      });
      c.on('close', () => { if (c !== conn) return; welcome ? lost() : lose({ type: 'peer-unavailable' }); });
      c.on('error', lose);
    });
  });

  let retrying = false;
  async function lost() {
    if (over || retrying) return;
    retrying = true;
    onStatus('lost');
    for (let i = 0; i < 6 && !over; i++) {
      await new Promise(r => setTimeout(r, 600 + i * 900));
      if (over) return;
      try { await connect(); retrying = false; return onStatus('back'); } catch { /* try again */ }
    }
    if (!over) { stop(); onEnd('lost'); }
  }
  function stop() { over = true; clearInterval(beat); setTimeout(() => peer?.destroy(), 150); }

  try { await connect(); } catch (e) { stop(); throw e; }
  beat = setInterval(() => {
    if (retrying) return;
    if (conn.open) conn.send({ t: 'ping' });
    if (Date.now() - seen > QUIET) lost();
  }, BEAT);
  return { send(m) { if (conn.open) conn.send(m); }, close: stop };
}
