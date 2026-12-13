/**
 * The Wrapped story's soundtrack: an original chiptune, synthesised here from nothing but maths,
 * so it carries no one else's copyright. In the spirit of a 1990s handheld RPG - pulse-wave lead,
 * 4-bit triangle bass, noise percussion - without borrowing any real game's melody.
 *
 *   node scripts/wrapped-music.mjs out.wav
 *   ffmpeg -i out.wav -c:a aac -b:a 128k public/audio/wrapped-theme.m4a
 *
 * Laid out against the video's timeline (VIDEO_SECONDS in wrapped-frame.tsx, 14s): a rising
 * arpeggio while the card flips in, the theme while the stats count up, a lift as the card starts
 * its laps, and a held tonic chord as it settles flat. Re-run it if that timeline changes.
 * Deterministic: the same file every run.
 */
import { writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) {
    console.error('usage: wrapped-music.mjs <out.wav>');
    process.exit(2);
}

const RATE = 44100;
const SECONDS = 14;
const BPM = 128;
const BEAT = 60 / BPM; // 0.469s; 7 bars of 4/4 land on 13.1s, the last bar rings out to 14s
const buf = new Float32Array(RATE * SECONDS);

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'C5' -> Hz, A4 = 440. */
const hz = (n) => 440 * 2 ** ((NOTE[n[0]] + (n[1] === '#' ? 1 : 0) + 12 * (Number(n.slice(-1)) + 1) - 69) / 12);

/** Attack/decay/sustain/release, in seconds, over a note of `len` seconds. */
function env(t, len, a = 0.004, d = 0.07, s = 0.65, r = 0.05) {
    if (t < a) return t / a;
    if (t < a + d) return 1 - ((1 - s) * (t - a)) / d;
    if (t < len) return s;
    return Math.max(0, s * (1 - (t - len) / r));
}

/** Add one note. `wave` maps a phase in [0, 1) to [-1, 1]. */
function note(start, len, freq, gain, wave, opts = {}) {
    const end = Math.min(buf.length, Math.floor((start + len + 0.06) * RATE));
    let phase = 0;
    for (let i = Math.floor(start * RATE); i < end; i++) {
        const t = i / RATE - start;
        // A little vibrato on held lead notes, the way handheld composers faked expression.
        const vib = opts.vibrato && t > 0.15 ? 1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * t) : 1;
        phase = (phase + (freq * vib) / RATE) % 1;
        buf[i] += wave(phase) * gain * env(t, len, opts.a, opts.d, opts.s, opts.r);
    }
}

const pulse = (duty) => (p) => (p < duty ? 1 : -1);
// The handheld's triangle was 4-bit, which is where its slightly buzzy bass comes from.
const tri4 = (p) => Math.round((p < 0.5 ? 4 * p - 1 : 3 - 4 * p) * 7.5) / 7.5;

// A 15-bit LFSR, the same kind of noise channel the hardware had. Seeded, so deterministic.
let lfsr = 0x7fff;
const noise = () => {
    const bit = (lfsr ^ (lfsr >> 1)) & 1;
    lfsr = (lfsr >> 1) | (bit << 14);
    return lfsr & 1 ? 1 : -1;
};

function hat(start, gain = 0.05) {
    for (let i = Math.floor(start * RATE), n = 0; n < 0.03 * RATE && i < buf.length; i++, n++) buf[i] += noise() * gain * (1 - n / (0.03 * RATE));
}
function snare(start, gain = 0.13) {
    for (let i = Math.floor(start * RATE), n = 0; n < 0.12 * RATE && i < buf.length; i++, n++)
        buf[i] += noise() * gain * Math.exp(-n / (0.035 * RATE));
}
function kick(start, gain = 0.4) {
    let phase = 0;
    for (let i = Math.floor(start * RATE), n = 0; n < 0.14 * RATE && i < buf.length; i++, n++) {
        const t = n / RATE;
        phase += (55 + 110 * Math.exp(-t * 35)) / RATE; // pitch drops: the thump
        buf[i] += Math.sin(2 * Math.PI * phase) * gain * Math.exp(-t * 18);
    }
}

// ---- the score ---------------------------------------------------------------------------------
// One bar = 8 eighth notes. '-' holds the previous note, '.' rests.
const bars = [
    // 1  intro: the card flips in (arpeggio only, see below)
    null,
    // 2-5  the theme, over C - Am - F - G
    'G4 E5 D5 C5 D5 E5 G5 E5',
    'A4 C5 E5 A5 G5 - E5 C5',
    'F5 E5 D5 C5 A4 C5 D5 F5',
    'G5 F5 E5 D5 B4 D5 G5 -',
    // 6-7  the lift, as the card begins its laps: F - G, climbing to the top
    'A5 G5 F5 E5 F5 G5 A5 C6',
    'B5 - G5 A5 B5 D6 B5 G5',
];
const chords = ['C', 'C', 'A', 'F', 'G', 'F', 'G'];
const triads = { C: ['C4', 'E4', 'G4'], A: ['A3', 'C4', 'E4'], F: ['F3', 'A3', 'C4'], G: ['G3', 'B3', 'D4'] };
const roots = { C: 'C2', A: 'A1', F: 'F2', G: 'G2' };
const up = (n, oct) => n[0] + (Number(n.slice(-1)) + oct);

const eighth = BEAT / 2;
bars.forEach((bar, b) => {
    const t0 = b * 4 * BEAT;
    const chord = chords[b];

    // Arpeggiated harmony in sixteenths, the classic way three channels sound like a band.
    for (let k = 0; k < 16; k++) {
        const n = triads[chord][k % 3];
        note(t0 + k * (BEAT / 4), BEAT / 4 - 0.01, hz(up(n, b === 0 ? 1 : 0)), b === 0 ? 0.07 + k * 0.005 : 0.05, pulse(0.125), { s: 0.5, r: 0.02 });
    }

    if (b === 0) return; // the intro is arpeggio and a cymbal, nothing else

    // Bass: root and octave, eighths.
    for (let k = 0; k < 8; k++) note(t0 + k * eighth, eighth * 0.9, hz(up(roots[chord], k % 2)), 0.26, tri4, { s: 0.9, r: 0.02 });

    // Drums: kick on 1 and 3, snare on 2 and 4, hats on the off-beats.
    for (let k = 0; k < 4; k++) {
        (k % 2 ? snare : kick)(t0 + k * BEAT);
        hat(t0 + k * BEAT + eighth);
    }

    // Lead.
    const notes = bar.split(' ');
    notes.forEach((n, k) => {
        if (n === '-' || n === '.') return;
        let len = eighth;
        for (let j = k + 1; j < notes.length && notes[j] === '-'; j++) len += eighth;
        note(t0 + k * eighth, len - 0.015, hz(n), 0.2, pulse(0.25), { vibrato: len > eighth });
    });
});

// Crash on the downbeat of the theme, and a roll into the final chord.
snare(4 * BEAT, 0.08);
for (let k = 0; k < 4; k++) snare(7 * 4 * BEAT - BEAT + k * (BEAT / 4), 0.06 + k * 0.02);

// 13.1s: the card lies flat. A held C major chord over the root, ringing out.
const end = 7 * 4 * BEAT;
const ring = SECONDS - end - 0.05;
for (const n of ['C5', 'E5', 'G5', 'C6']) note(end, ring, hz(n), 0.09, pulse(0.25), { d: 0.25, s: 0.45, r: 0.05, vibrato: true });
note(end, ring, hz('C2'), 0.3, tri4, { d: 0.3, s: 0.6 });
kick(end, 0.45);

// ---- master: gentle low-pass, soft clip, fades -------------------------------------------------
let lp = 0;
const pcm = Buffer.alloc(buf.length * 2);
for (let i = 0; i < buf.length; i++) {
    lp += 0.45 * (buf[i] - lp); // one-pole, takes the fizz off the raw pulses
    const fade = Math.min(1, i / (0.02 * RATE), (buf.length - i) / (0.6 * RATE));
    pcm.writeInt16LE(Math.round(Math.tanh(lp * 1.2) * fade * 0.9 * 32767), i * 2);
}

const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + pcm.length, 4);
header.write('WAVEfmt ', 8);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20); // PCM
header.writeUInt16LE(1, 22); // mono
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(pcm.length, 40);
writeFileSync(out, Buffer.concat([header, pcm]));
console.log(JSON.stringify({ seconds: SECONDS, bpm: BPM, bytes: 44 + pcm.length }));
