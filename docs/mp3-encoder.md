# The MP3 encoder

Every MP3 the app writes, from Export (MP3, or Both), from Publish when an
export was only a WAV, and from the agent's `export_audio`, is written by one
encoder: a fork of the LAME encoder that searches harder, frame by frame, for
where the bits do the most good, and looks 48 frames ahead to spend them
([source](https://github.com/marcoarment/flame)). It is compiled to
WebAssembly in `app/frontend/audio/mp3-encoder.mjs` and loaded the first time
an MP3 is asked for. Kieran asked for it on 2026-12-18 ("can we implement this
for export?"). Until then the app used stock LAME, from the npm package
`wasm-media-encoders`, which is gone from `package.json`.

The files are what they were: constant bit rate, 320 kbps, joint stereo, or
mono for a piece in one channel, at 44.1 or 48 kHz (a render at a higher rate
is resampled by the encoder), with no Info frame at the head. A sample that is
not a finite number is written as silence, where the encoder would otherwise
refuse the whole chunk.

How the module is built, from which commit, and the license it is under:
[mp3-encoder/README.md](../mp3-encoder/README.md).

## What was measured

Four of the landing page's pieces (1, 8, 10 and 16), each rendered whole by
the standalone build in headless Chromium, 101 to 107 seconds at 44.1 kHz in
24 bits, encoded by both encoders as the app ships them, run in Node, and
decoded again with ffmpeg. The measures are the fork's own benchmark's, ported
to numpy: the log-spectral distance over Bark bands (lower is closer to the
render), the noise-to-mask ratio over Bark bands (lower means the coding noise
sits further under what the music masks), and the share of frames with a hole
between 8 and 16 kHz.

At 320 kbps, stereo, which is what Export writes:

| Piece | Distance, before | Distance, now | Noise to mask, before | Noise to mask, now | Holes |
| --- | --- | --- | --- | --- | --- |
| 1 | 0.10 | 0.06 | -20.77 dB | -24.28 dB | none either way |
| 8 | 0.13 | 0.09 | -17.49 dB | -20.75 dB | none either way |
| 10 | 0.17 | 0.15 | -14.81 dB | -15.94 dB | none either way |
| 16 | 0.14 | 0.11 | -15.68 dB | -17.23 dB | none either way |
| 8, rendered at 48 kHz | 0.14 | 0.10 | -17.60 dB | -20.64 dB | none either way |

Piece 16 in one channel, at 320 kbps: the same distance (0.03), noise to mask
-29.07 dB before and -29.78 dB now.

So at the bit rate the app writes, the new encoder measured closer to the
render on every piece, by both measures. Nobody has listened to the two side
by side.

At rates the app does not write it is mixed. At 128 and 96 kbps in stereo
the noise to mask is lower on every piece (at 128 kbps -8.01 to -9.03 dB,
-6.02 to -7.33, -3.43 to -5.20 and -3.99 to -4.99), but the distance and the
holes are sometimes worse: piece 1 at 128 kbps has holes in 5.89% of its
frames where it had 0.45%, and at 96 kbps in 29.56% where it had 7.43%. In
one channel the new encoder was better at both rates.

### What it costs

It is slower. On the container's processor (an Intel Xeon at 2.10 GHz, in
Node) it encoded a stereo piece at 8 to 9 times as fast as it plays, where the
old one ran at 29 to 48 times: about five times slower. An eight-minute piece
takes about 53 seconds to become an MP3 there, after its render. In one
channel it ran at 39 times, where the old one ran at 73. The encoder runs in a
worker of its own (`app/frontend/audio/mp3-worker.ts`), on a copy of the
render, so the page goes on drawing while it works and a hidden tab, whose
timers the browser slows, does not slow it. The old encoder ran on the page's
thread, a second of sound at a time. Where the page may not start the worker,
it encodes on its own thread as before, a quarter of a second at a time.

The module is 672 KB, 296 KB as the server sends it compressed, in a chunk of
its own that only an MP3 loads. The WebAssembly is in it as base64, so the
file is text.

## What has been checked, and where

- In this repository's tests (`app/frontend/audio/mp3.test.ts`), with the real
  module in Node: a mono file is marked mono, a 96 kHz render comes out at
  48 kHz in whole 960-byte frames, a render with NaN and infinite samples is
  still a whole file, and the same render twice gives the same bytes.
- In headless Chromium, on the standalone build: piece 1 exported as Both
  through `export_audio`, 101 seconds, with the MP3 written in its worker;
  the MP3 decoded in the page (`decodeAudioData`, 101.07 s, two channels) and
  by ffmpeg with no error, 320 kbps, 44.1 kHz. That export took 71 seconds
  for the render and both files together.
- The module was built twice from the same commit with the same Emscripten,
  and the two were the same bytes. It encoded at 8, 16, 22.05, 24, 32, 44.1
  and 48 kHz, and from 88.2 and 96 kHz, in stereo and in one channel.
- Not tried: the Mac app, Safari, a phone, and a piece longer than about two
  minutes. The scripts that measured, a render rig and a numpy port of the
  benchmark's measures, are not in this repository: they and the scores are
  kept in the shared files of the project the work was done in, under
  `ambient-live/mp3-encoder/`.
- Considered and not built: WebAssembly's vector instructions. With them the
  library's build picks code written for a desktop processor's own vector
  instructions, which does not compile for WebAssembly.
