---
title: A better MP3 encoder for export - Plan
date: 2026-12-18
type: feat
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# A better MP3 encoder for export - Plan

## Goal Capsule

- **Objective:** An MP3 exported from Ambient Town, in the browser, on the site and in the Mac app, holds the render more faithfully at the same 320 kbps and the same size as today, and is still a plain constant-bit-rate MP3 that every player opens.
- **Means:** Compile the encoder at https://github.com/marcoarment/flame (an LGPL fork of the LAME encoder with a rate-distortion quantizer and 48 frames of lookahead) to WebAssembly and use it in place of `wasm-media-encoders` behind the existing `Mp3EncoderLike` interface (KTD1, KTD2).
- **Authority hierarchy:** Kieran's ask ("https://github.com/marcoarment/flame can we implement this for export?"), then `AGENTS.md` (checks before a merge, wording, honest docs), then this plan.
- **Stop conditions:** Stop if the encoder does not build to WebAssembly, if its files fail to decode in Chromium or ffmpeg, if it does not measure better than today's encoder at 320 kbps stereo on real renders, or if the license cannot be met.
- **Execution profile:** One branch, `claude/project-thread-feya1w`, merged into `main` by the thread once the checks pass (no pull request, per `AGENTS.md`).

## Product Contract

### Summary

Export keeps its MP3 at 320 kbps and swaps the encoder that writes it. The new encoder ships as a WebAssembly module the repository builds from a pinned commit, loaded only when an MP3 is asked for, as today. A measurement of the new encoder against the old one on real renders is written down.

### Problem Frame

Export writes its MP3 with stock LAME from `wasm-media-encoders` 0.7.0 (`app/frontend/audio/mp3.ts`). Kieran pointed at a fork of LAME that its authors measure well ahead of stock LAME at the same bit rate. The MP3 is what goes to SoundCloud, to Publish and to the account's kept exports, so its fidelity is what most listeners hear of a piece.

### Requirements

Encoder

- R1. Every MP3 the app writes (export, Publish's MP3 of a WAV, the agent's `export_audio`) is written by the new encoder.
- R2. An MP3 stays MPEG-1 layer III, constant bit rate, at the rates and bit rates `mp3SampleRate` and `mp3BitrateKbps` name today, so files, sizes and Publish's `MP3_BYTES_PER_SEC` are unchanged.
- R3. The encoder module is fetched only the first time an MP3 is asked for, and the page keeps drawing while it encodes, as today.
- R4. A render holding a sample that is not a finite number still gives an MP3, with that sample written as silence.

Build and license

- R5. The module is built from the encoder's pinned commit by a script in the repository and committed, so the app builds without Emscripten.
- R6. The README's license section names the encoder, its license (LGPL 2) and where its source and the build are, and the module's notice keeps the library's copyright.

Truth

- R7. A doc says how the new encoder compared with the old on real renders, by what measure, on which machine, and that nobody has listened.

### Scope Boundaries

- No new control and no change to the export panel, Publish or the agent's tools: the bit rate stays 320 kbps.
- Deferred: a smaller-size choice (96 or 128 kbps), where this encoder gains the most; a gapless (Info/LAME) tag. (The encoder in a worker, deferred here, was built after review: the new encoder is about five times slower, which held up the page.)

### Assumptions

- Keeping 320 kbps is what Kieran wants; offering a smaller file is a later choice of his.
- The LGPL is met by shipping the encoder inlined in a generated module whose pinned source, build script and notice are named in the repository (R6), so anyone can rebuild it with changes; the module is not claimed to be a separately replaceable file.

## Planning Contract

### Key Technical Decisions

- KTD1. One single-file ES module, built by Emscripten with `-sMODULARIZE -sEXPORT_ES6 -sSINGLE_FILE -sENVIRONMENT=web,worker -sALLOW_MEMORY_GROWTH -O3` (and a megabyte of stack, with the WebAssembly as base64), committed as `app/frontend/audio/mp3-encoder.mjs`. It loads the same way in the page, the Mac app's standalone build and Vitest's Node (which loads a web build), with no `?url` asset and no fetch path to set up; the cost is base64 size, which the old package paid too (about 780 KB).
- KTD2. A small C wrapper, `mp3-encoder/encoder.c`, owns the LAME calls: create with input rate, output rate, channels and bit rate; hand out one float buffer per channel of a fixed chunk; encode a chunk; flush; free. It calls `lame_encode_buffer_ieee_float` and zeroes non-finite samples first (R4). `mp3.ts` keeps `Mp3EncoderLike` and wraps the module in it, so `encodeMp3`, its slicing and its tests stay.
- KTD3. No Info/Xing frame (`lame_set_bWriteVbrTag(0)`), as today's files have none; the first bytes are an audio frame and the length is whole frames.
- KTD4. The build script clones the encoder's source and checks out commit `28370fe33d6177208f731a3ef1f290605d117a04`, verifying `git rev-parse HEAD`; the source is not vendored (the quantizer header alone is 816 KB). It requires Emscripten 7.0.5 and checks the version before building. The commit and Emscripten version are written at the top of the generated module.
- KTD5. Files and names in the repository are generic (`mp3-encoder`); the encoder's own name appears only where its license and source are cited (README, the doc, the build script, the module's header comment), as LAME's does today in `mp3.ts`.

### Risks & Dependencies

- The encoder keeps 48 frames of lookahead, so `encode` returns nothing for the first second or so and `finalize` returns more; `encodeMp3` already concatenates whatever comes. Progress may stall near the end; acceptable.
- Speed: its search costs more than stock LAME. Measure realtime multiple in Chromium; stop if an 8-minute export's MP3 takes more than a minute on the container.
- The upstream repository could vanish; the LGPL then asks us to hand out the source ourselves. The doc says where the pinned commit is; vendoring is the fallback.

## Implementation Units

### U1. Build the encoder to WebAssembly

- **Goal:** `script/build-mp3-encoder` produces `app/frontend/audio/mp3-encoder.mjs` and its type declaration from the pinned commit.
- **Requirements:** R5, R6, KTD1, KTD2, KTD4.
- **Files:** `mp3-encoder/encoder.c`, `mp3-encoder/README.md`, `script/build-mp3-encoder`, `app/frontend/audio/mp3-encoder.mjs` (generated), `app/frontend/audio/mp3-encoder.d.mts`.
- **Approach:** Follow `script/build-engine` and `engine/README.md`. Compile the libmp3lame sources listed in `lame/libmp3lame/Makefile.am` (no vector routines, no decoder) with a hand-written `config.h`, plus the wrapper.
- **Test scenarios:** covered by U2's tests running the committed module.
- **Verification:** the script runs from a clean directory and reproduces the committed module byte for byte.

### U2. Use it in `mp3.ts`

- **Goal:** `loadEncoder` builds an `Mp3EncoderLike` over the new module. `wasm-media-encoders` stays installed until U3 has measured; U4 removes it.
- **Requirements:** R1 to R4, KTD2, KTD3.
- **Files:** `app/frontend/audio/mp3.ts`, `app/frontend/audio/mp3.test.ts`.
- **Test scenarios:** a negative return from any LAME call is thrown as an error, never taken as a length; the two existing real-encoder tests pass unchanged; a stereo second at 48 kHz comes back as whole 960-byte frames covering the sound plus at most four; mono writes; 96 kHz comes out at 48 kHz; a chunk with NaN and Infinity does not throw and the file decodes; two encodes of one render give the same bytes; the encoder's memory is freed after `finalize`.
- **Verification:** `npx vitest run app/frontend/audio app/frontend/pages/live/publish`.

### U3. Measure and write it down

- **Goal:** A doc says what the new encoder did against the old.
- **Requirements:** R6, R7.
- **Files:** `docs/mp3-encoder.md`, `README.md` (License).
- **Approach:** Render two or three real pieces in the standalone build in headless Chromium (WAV), encode each with the old package and the new module at 320 and 128 kbps, decode with ffmpeg, line up the encoder delay, and compare with the WAV by log-spectral distance and noise-to-signal by band; time both encoders in Chromium.
- **Verification:** the numbers in the doc come from a script kept beside the doc or in the project's files, the doc says nobody listened and whether mono and renders above 48 kHz were covered, and the stop condition is judged on them before U4.

### U4. Drop the old encoder

- **Goal:** `wasm-media-encoders` leaves `package.json` and `package-lock.json` once U3's numbers pass the stop condition.
- **Requirements:** R1.
- **Files:** `package.json`, `package-lock.json`.
- **Verification:** `grep -r wasm-media-encoders app standalone desktop bridge` finds nothing; `npm run check` and `npm test` pass.

## Verification Contract

- `npm run check`, `npm test` (whole, alone, `--maxWorkers=2`), `npm run standalone`.
- An export of a real piece as MP3 through `window.ambientLive.call('export_audio', …)` in the standalone build in headless Chromium, decoded by ffmpeg with no error.
- `bin/rails test` and `bin/rubocop` only if Ruby changed (it should not).

## Definition of Done

- Every requirement holds and the checks above pass on the branch with `main` brought in.
- No code of a tried-and-dropped approach is left in the diff.
- The branch is merged into `main` and the thread names the merge.
