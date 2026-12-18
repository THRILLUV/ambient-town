# The MP3 encoder

Export writes its MP3s with the encoder at
https://github.com/marcoarment/flame, a fork of the LAME MP3 encoder, compiled
to WebAssembly. Its files are plain constant-bit-rate MP3s.

- `encoder.c` is a flat C interface over the library: one encoder per file,
  float buffers per channel, a chunk at a time, then a flush. A sample that is
  not a finite number is written as silence.
- `script/build-mp3-encoder` clones the library at a pinned commit, builds it
  with Emscripten 7.0.5 and links it with `encoder.c` into
  `app/frontend/audio/mp3-encoder.mjs`, one ES module with the WebAssembly in
  it as base64, so git and a review see a text file. The module is committed, so the app builds without Emscripten. Two
  builds with the same commit and the same Emscripten give the same bytes.
- `app/frontend/audio/mp3.ts` is the module's one caller. It loads it the
  first time an MP3 is asked for.

What was measured of it, and what it costs: [docs/mp3-encoder.md](../docs/mp3-encoder.md).

## License

The library is under the GNU Library General Public License, version 2 or
later (`COPYING` and `lame/COPYING` in its repository), copyright the LAME
project and the fork's authors. `encoder.c` is released under the same
license. The rest of this repository is MIT.

The generated module holds the library compiled. Its source is the pinned
commit named at the top of `script/build-mp3-encoder` and of the module, and
the build script and the wrapper are here, so anyone can change the library
and build the module again.
