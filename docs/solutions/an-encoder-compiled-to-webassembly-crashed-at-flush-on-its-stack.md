---
title: An encoder compiled to WebAssembly crashed at its flush, on Emscripten's small stack
area: frontend
date: 2026-12-18
problem_type: gotcha
component: script/build-mp3-encoder
tags: [emscripten, webassembly, mp3, stack, single-file]
applies_when: A C library built with Emscripten runs for a while and then dies with "RuntimeError: unreachable", or a generated module shows up in git as a binary file.
---

## Problem

The MP3 encoder (`mp3-encoder/encoder.c` over the LAME fork, built by
`script/build-mp3-encoder`) encoded every chunk of a render and then died at
`enc_flush` with `RuntimeError: unreachable`, and nothing else. The same
library built natively for Linux encoded the same sound to the end.

Separately, the first module it wrote was a `.mjs` that git listed as a
binary file, and its diff could not be read.

## Cause

Emscripten gives a program a stack of 64 KB unless told otherwise. The fork's
frame solver keeps large tables on the stack, and the flush, which solves the
last frames it looked ahead over all at once, went past 64 KB. A WebAssembly
build has no guard page: it stops at the first check the compiler left, which
reads as `unreachable`. A debug build (`-O0 -sASSERTIONS=2
-sSTACK_OVERFLOW_CHECK=2`) names the overflow and the function,
`fq_frame_solve`.

The binary file: `-sSINGLE_FILE` writes the WebAssembly into the JavaScript
as raw bytes by default in Emscripten 7, not as base64, so the module holds
NUL bytes.

## Solution

`script/build-mp3-encoder` links with `-sSTACK_SIZE=1048576`. The encoder
went through a stress run of every rate at 128 KB and 256 KB in a build at
`-O1`; a megabyte leaves room for a compiler that inlines more.
`-sSINGLE_FILE_BINARY_ENCODE=0` writes the WebAssembly as base64, so the
module is plain text, about 12% larger.

## Prevention

`app/frontend/audio/mp3.test.ts` encodes with the real module to the flush,
so a build with too small a stack fails the suite. Building again with
another Emscripten version is refused by the script itself, since another
version writes other bytes and may set other defaults. Not tried: a build
with WebAssembly's vector instructions, which the library's configure turns
into code for a desktop processor that does not compile.
