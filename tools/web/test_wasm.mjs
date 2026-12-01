// A check of the web version's engine (node tools/web/test_wasm.mjs [ra.wasm]): the demo kit and groove load,
// the player plans notes and locks, and the simulator plays them (not silence).
import { readFileSync } from 'node:fs';

const file = process.argv[2] || 'site/app/ra.wasm';
const bytes = readFileSync(file);
let failures = 0;
const check = (ok, what) => { if (!ok) { ++failures; console.log('FAILED: ' + what); } };

function load () {
  let memory;
  const wasi = {
    fd_write: () => 0, fd_close: () => 0, fd_seek: () => 0,
  };
  const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), { wasi_snapshot_preview1: wasi });
  memory = inst.exports.memory;
  inst.exports._initialize();
  const x = { ...inst.exports };
  x.bytes = (n) => new Uint8Array(memory.buffer, x.ra_scratch(), n).slice();
  x.text = (n) => new TextDecoder().decode(x.bytes(n));
  x.mem = () => memory;
  return x;
}

const m = load();
m.ra_model_init(3);
check(m.text(m.ra_kit_name()) === 'SIM 04', 'kit name: ' + m.text(m.ra_kit_name()));
check(m.text(m.ra_track_name(0)) === 'Kick', 'track 1 name');
check(m.ra_track_get(2, 1) === 64, 'snare length 64');
{
  // solo (field 10) and audible (11): one solo silences the others; mute and solo exclude each other
  const t = load();
  t.ra_model_init(3);
  t.ra_track_set(2, 10, 1);
  check(t.ra_track_get(2, 10) === 1 && t.ra_track_get(2, 11) === 1 && t.ra_track_get(0, 11) === 0, 'solo silences the others');
  t.ra_track_set(2, 3, 1);
  check(t.ra_track_get(2, 3) === 1 && t.ra_track_get(2, 10) === 0 && t.ra_track_get(0, 11) === 1, 'a muted sound leaves the solo');
  // a sound as a file and back, into another slot
  {
    const n = t.ra_sound_save(1), file = t.bytes(n).slice();
    check(n > 100 && file[0] === 0xf0 && file[4] === 0x10, 'sound file is one sound dump');
    const p = t.ra_alloc(file.length); new Uint8Array(t.memory.buffer, p, file.length).set(file);
    const out = t.ra_sound_take(4, p, file.length);
    let same = true;
    for (const a of [0x01, 0x05, 0x27, 0x35, 0x46]) same = same && t.ra_sound_get(4, a) === t.ra_sound_get(1, a);
    check(out > 100 && same, 'a sound file loads into another sound');
    check(t.ra_sound_take(4, p, 3) === -1, 'not a sound: refused');
  }
  // FX Select: the message, then the chosen effect's Output to another value and back
  const n = t.ra_sound_edit(0, 0x56, 1), b = t.bytes(n);
  const ends = [...b].filter(x => x === 0xf7).length;
  check(ends === 3 && b[4] === 0x20 && b[b.length - 2 - 1] === t.ra_fx_get(1, 1), 'fx select comes with its effect output: ' + ends);
}
check(Math.abs(m.ra_tempo() - 124) < 1e-9, 'tempo 124');
{
  // the sequence as a MIDI file: names in, a Standard MIDI File out, one track per sound that plays
  const names = new TextEncoder().encode(Array.from({ length: 24 }, (_, t) => (t < 9 ? '0' : '') + (t + 1) + ' SON').join('\n') + '\0');
  const p = m.ra_alloc(names.length);
  new Uint8Array(m.mem().buffer, p, names.length).set(names);
  const n = m.ra_pattern_midi(p, 124);
  m.ra_free(p);
  const f = m.bytes(n);
  const tracks = (f[10] << 8) | f[11];
  check(n > 100 && String.fromCharCode(...f.slice(0, 4)) === 'MThd' && f[9] === 1, 'midi file');
  check(tracks === m.ra_pattern_midi_info(1) + 1 && m.ra_pattern_midi_info(0) >= 1 && m.ra_pattern_midi_info(3) > 0, 'midi file: tracks, bars, locks');
}
check(m.text(m.ra_param_name(0, 0x27)) === 'Cutoff', 'parameter name: ' + m.text(m.ra_param_name(0, 0x27)));
check(m.text(m.ra_value_names(0, 0x01)).split('\n')[0].length > 0, 'shape names');

// what the player plans over two bars
const n = m.ra_plan(0, 8, 0.02);
const plan = m.bytes(m.ra_scratch_size());
const dv = new DataView(plan.buffer);
let off = 0, ons = 0, params = 0;
const events = [];
for (let i = 0; i < n; ++i) {
  off = (off + 7) & ~7;
  const ppq = dv.getFloat64(off, true), track = dv.getInt32(off + 8, true), kind = dv.getInt32(off + 12, true), size = dv.getInt32(off + 16, true);
  const msg = plan.slice(off + 20, off + 20 + size);
  off += 20 + size;
  events.push({ ppq, track, kind, msg });
  if (kind === 1) ++ons;
  if (kind === 0) ++params;
}
check(ons > 20, 'notes planned: ' + ons);
check(params >= 2, 'locks planned: ' + params);
check(events.every(e => e.ppq >= -0.1 && e.ppq < 8.1), 'times in range');
check(events.filter(e => e.kind === 1 && e.track === 0).length === 8, 'eight kicks in two bars');

// the simulator plays them
const s = load();
const rate = 48000, block = 128;
s.ra_synth_init(rate, block);
const ptr = s.ra_alloc(512);
for (let i = 0; i < 24; ++i) {
  const d = m.bytes(m.ra_sound_data(i));
  new Uint8Array(s.mem().buffer, ptr, d.length).set(d);
  s.ra_synth_set_sound(i, ptr);
}
for (let e = 0; e < 4; ++e) {
  const d = m.bytes(m.ra_fx_data(e));
  new Uint8Array(s.mem().buffer, ptr, d.length).set(d);
  s.ra_synth_set_fx(e, ptr);
}
s.ra_synth_channel(1);
s.ra_synth_tempo(124);
const perPpq = rate * 60 / 124;
let frame = 0, peak = 0, sum = 0, count = 0, next = 0;
events.sort((a, b) => a.ppq - b.ppq);
while (frame < perPpq * 8) {
  while (next < events.length && events[next].ppq * perPpq < frame + block) {
    const msg = events[next++].msg;
    new Uint8Array(s.mem().buffer, ptr, msg.length).set(msg);
    s.ra_synth_midi(ptr, msg.length);
  }
  s.ra_synth_render(block);
  const l = new Float32Array(s.mem().buffer, s.ra_synth_left(), block);
  for (const v of l) { peak = Math.max(peak, Math.abs(v)); sum += v * v; ++count; }
  frame += block;
}
const rms = Math.sqrt(sum / count);

// the morph: a demo kit in B, the fader half way, an edit with A armed
{
  const split = (n) => { const b = m.bytes(n), out = []; for (let i = 0, st = 0; i < b.length; ++i) if (b[i] === 0xf7) { out.push(b.slice(st, i + 1)); st = i + 1; } return out; };
  check(m.ra_morph_differs() === 0, 'no morph at first');
  const a27 = m.ra_sound_get(2, 0x27);
  check(split(m.ra_morph_load_demo(1, 9)).length === 0, 'B loaded at A: nothing heard changes');
  const b27 = m.ra_morph_end(1, 2, 0x27);
  check(m.ra_morph_differs() === 1, 'A and B differ');
  const msgs = split(m.ra_morph_set_position(1));
  check(msgs.length > 0 && msgs.every(d => d[0] === 0xf0), 'messages at B: ' + msgs.length);
  check(m.ra_sound_get(2, 0x27) === b27, 'heard = B');
  m.ra_morph_set_position(0.5);
  check(m.ra_sound_get(2, 0x27) === Math.round((a27 + b27) / 2) || Math.abs(m.ra_sound_get(2, 0x27) - (a27 + b27) / 2) <= 0.5, 'half way');
  m.ra_morph_arm(0);
  const out = split(m.ra_sound_edit(2, 0x27, 0));
  check(m.ra_morph_end(0, 2, 0x27) === 0 && m.ra_morph_end(1, 2, 0x27) === b27, 'armed A: only A');
  check(m.ra_shown_sound(2, 0x27) === 0, 'the page shows A');
  check(m.ra_sound_get(2, 0x27) === Math.round(b27 / 2) && out.length === 1, 'heard half of it');
  m.ra_morph_arm(-1);
  const saved = m.bytes(m.ra_morph_save());
  m.ra_morph_flatten();
  check(m.ra_morph_differs() === 0, 'flattened');
  const sp = m.ra_alloc(saved.length);
  new Uint8Array(m.mem().buffer, sp, saved.length).set(saved);
  check(m.ra_morph_restore(sp, saved.length) >= 0 && m.ra_morph_differs() === 1, 'morph back');
}
check(peak > 0.05 && peak < 4, 'peak ' + peak.toFixed(3));
check(rms > 0.005, 'rms ' + rms.toFixed(4));
// Waldorf's files: a program as their MIDI files have it (dumps to buffer 0x30, the patterns, then the order to
// store it as program 7), read back as a kit with its patterns, loaded, and the patterns into the sequencer
{
  const w = load();
  w.ra_model_init(3);
  const split = (b) => { const out = []; for (let i = 0, st = 0; i < b.length; ++i) if (b[i] === 0xf7) { out.push(b.slice(st, i + 1)); st = i + 1; } return out; };
  const withBytes = (x, b, fn) => { const p = x.ra_alloc(b.length); new Uint8Array(x.mem().buffer, p, b.length).set(b); try { return fn(p, b.length); } finally { x.ra_free(p); } };
  const seal = (m) => { let sum = 0; for (let i = 4; i < m.length - 2; ++i) sum += m[i]; m[m.length - 2] = sum & 0x7f; return m; };
  const pats = split(w.bytes(w.ra_patterns_from_seq(-1)));
  check(pats.length === 24, 'sequence -> 24 pattern dumps: ' + pats.length);
  const msgs = split(w.bytes(w.ra_kit_save())).map(m => { m[3] = 0; m[5] = 0x30; return seal(m); });
  check(msgs.length === 29 + 24, 'kit file with its patterns: ' + msgs.length);
  msgs.push(seal(new Uint8Array([0xf0, 0x3e, 0x11, 0, 0x07, 0x01, 0x30, 0x06, 0, 0xf7])));
  const trk = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20];
  for (const m of msgs) { trk.push(0, 0xf0); const len = m.length - 1; if (len >= 128) trk.push(0x80 | (len >> 7)); trk.push(len & 0x7f); trk.push(...m.slice(1)); }
  trk.push(0, 0xff, 0x2f, 0);
  const smf = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, trk.length >> 8, trk.length & 255, ...trk]);
  const got = withBytes(w, smf, (p, len) => w.ra_bank_read(p, len));
  check(got === 1, 'one program in the file: ' + got);
  check(w.ra_bank_number(0) === 6 && w.ra_bank_has_kit(0) === 1 && w.text(w.ra_bank_name(0)) === 'SIM 04', 'its number, kit and name');
  const filledTracks = [...Array(24).keys()].filter(t => [...Array(16).keys()].some(s => w.ra_track_is_on(t, s) === 1)).length;
  check(w.ra_bank_patterns(0) === filledTracks, 'patterns with notes: ' + w.ra_bank_patterns(0) + ' / ' + filledTracks);
  const syx = w.bytes(w.ra_bank_syx(0));
  // another page: the kit taken (the unit gets its dumps), then its patterns into the sequencer
  const v = load();
  v.ra_model_init(0);
  const sent = withBytes(v, syx, (p, len) => v.ra_kit_take(p, len));
  check(sent > 0 && v.text(v.ra_kit_name()) === 'SIM 04' && v.ra_kit_patterns() === filledTracks, 'kit taken with its patterns');
  check(split(v.bytes(sent)).filter(m => m[4] === 0x13).length === 24, 'the unit gets 24 pattern dumps');
  for (let t = 0; t < 24; ++t) v.ra_track_op(t, 2, 0);
  check(v.ra_patterns_to_seq(0, 0, 0) === filledTracks, 'patterns -> sequencer');
  let same = true;
  for (let s = 0; s < 16; ++s) same = same && v.ra_track_is_on(0, s) === w.ra_track_is_on(0, s);
  check(same && v.ra_track_get(0, 1) === w.ra_track_get(0, 1), 'the kick comes back as it was');
  // a file of patterns alone
  const only = new Uint8Array(pats.map(m => [...seal(m)]).flat());
  check(withBytes(w, only, (p, len) => w.ra_bank_read(p, len)) === 1 && w.ra_bank_has_kit(0) === 0, 'patterns alone: no kit');
  const onlySyx = w.bytes(w.ra_bank_syx(0));
  check(withBytes(v, onlySyx, (p, len) => v.ra_kit_take(p, len)) === -1, 'patterns alone are no kit to load');
  check(withBytes(v, onlySyx, (p, len) => v.ra_patterns_take(p, len)) > 0, 'patterns alone into the kit');
  check(withBytes(v, onlySyx, (p, len) => v.ra_patterns_to_seq(p, len, 1)) === filledTracks, 'patterns alone -> sequencer');
  // nothing in a file of something else
  check(withBytes(w, new Uint8Array([1, 2, 3, 4]), (p, len) => w.ra_bank_read(p, len)) === 0, 'not a Waldorf file');
}

console.log(`plan: ${n} events (${ons} notes, ${params} parameters) · audio peak ${peak.toFixed(3)} rms ${rms.toFixed(4)}`);
if (failures) { console.log(failures + ' failed'); process.exit(1); }
console.log('web engine: all passed');
