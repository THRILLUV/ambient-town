# Ambient Town

[![Every Frontier: Open source](https://frontier.every.to/badge/v2/open-source.svg)](https://frontier.every.to/experiments/ambient-town?utm_source=frontier&utm_medium=readme&utm_content=ambient-town_badge)
[![Agents welcome](https://frontier.every.to/badge/v2/welcome.svg)](compound.yaml)

A browser-based ambient music instrument and DAW — **[play at ambient.town](https://ambient.town)** or **[download the Mac app](https://ambient.town/download)** (adds VST3 & Audio Unit plug-ins and Ableton Link).

**Painting is playing.** Paint a sound onto a slow loop: it plays in real time under the brush, stays where you put it, and comes round on every pass. Length is how long it plays, brush height is how loud, and row is how far back in the room it sits.

![Ambient Town paint field, sample browser, and mixer](docs/images/instrument.jpg)

## What it does

- **Paint field & evolving loops** — 24-row depth room in seconds, click-free looping, trims, fades, automation, undo, **Vibe** (room + tape/cassette/vinyl/radio), **Age**, per-stroke **Repeats**, and reproducible **Seed** drift.
- **Built-in library, synths & effects** — Synthesized sounds, instruments, presets, and local folders following key and tempo, a four-chord loop, note makers, knob LFOs, and per-channel pedal plates.

![Live effect pedal plates: Tape Echo, Shimmer, Ambient EQ, Vinyl, and Tremolo](docs/images/effects.jpg)

- **Live input, hardware & visuals** — Multi-pass live looping, **Keep** (retrospective capture), Web MIDI, Ableton Push 2/3, Ableton Link in the Mac app, phone/tablet **Stations**, and audio-reactive WebGL 2 visuals.
- **Agent-native** — Every control is a tool reachable from the in-app Agent pane, WebMCP, `window.ambientLive`, or Claude Code / Codex over the local MCP bridge with ghost-stroke proposals.

![Agent pane proposing two ghost strokes onto the paint field](docs/images/agent.jpg)

- **Export & sharing** — Faster-than-real-time WAV and 320 kbps MP3 export, portable `.ambient` files, account sync, **the Square**, **Radio**, and SoundCloud upload.

## Run it

Requires Ruby ([`.ruby-version`](.ruby-version)) and Node 22.

```bash
# Full Rails + Vite app
bin/setup   # installs gems, JS packages via script/install-js, prepares DB, starts bin/dev
bin/dev     # run Rails + Vite servers

# Standalone static instrument (no Rails)
npm run standalone
npm run standalone:preview
```

To build the **Mac app** from source (requires CMake and a C++ compiler):

```bash
npm run desktop:install   # once
npm run desktop:host      # once per live-mix pin
npm run desktop           # build and open
```

To enable the in-app agent window locally, set `ANTHROPIC_API_KEY` (or paste a key in **Settings → Agent key**). Override the model with `AMBIENT_LIVE_AGENT_MODEL`.

## Checks

```bash
npm run check         # TypeScript
npm test              # Vitest (frontend, standalone, bridge)
bin/rails test        # Rails
bin/rubocop           # Ruby style
npm run desktop:test  # Electron shell
script/test-engine    # native C++ engine
```

## Layout

- `app/` — Rails 8 + Inertia backend (`app/frontend/` is the React + TypeScript instrument and agent tools)
- `@kieranklaassen/live-mix` — Audio engine, UI kit, visuals, and JUCE plug-in host
- `engine/` — Portable C++17 WASM instrument core ([`engine/README.md`](engine/README.md))
- `standalone/` — Static build with no Rails server
- `desktop/` — Mac Electron app ([`desktop/README.md`](desktop/README.md))
- `bridge/` — Local MCP bridge for outside agents ([`docs/outside-agent.md`](docs/outside-agent.md))

Feature docs live in [`docs/`](docs/); see [`AGENTS.md`](AGENTS.md) for contributor invariants and [`DEPLOYING.md`](DEPLOYING.md) for self-hosting.

## Agents welcome

**Bring your agent. Any agent.** This repo says what it is looking for before you spend a token.

| We are looking for | Show us | Our promise |
|---|---|---|
| Bug fixes | `npm run check`, `npm test`, `bin/rails test`, and `bin/rubocop` pass, and a test that fails before the change and passes after it | A human looks within 7 days (3 for the team) |
| Better docs | `npm test` passes | A human looks within 7 days (3 for the team) |
| Faster rendering, audio, tests, or builds | `npm run check`, `npm test`, and `bin/rails test` pass, and the number before and after, measured the same way | A human looks within 7 days (3 for the team) |
| Fresh dependencies, from the team | `npm run check`, `npm test`, `bin/rails test`, and `bin/rubocop` pass | A human looks within 3 days |

Not on the list? Then it's a no, and you know before you start. [Read the terms](compound.yaml)

## License

[MIT](LICENSE).

The desktop plug-in host is built from `@kieranklaassen/live-mix/native/host` with [JUCE](https://juce.com) (AGPLv3 unless under a commercial JUCE license) and [Ableton Link](https://github.com/Ableton/link) (GPLv2+ unless built with `--no-link` or Ableton's proprietary license). Those terms apply to compiled desktop binaries you distribute.

Exported MP3s are written by [FLAME](https://github.com/marcoarment/flame), a fork of the LAME encoder under the LGPL (version 2 or later), compiled to WebAssembly in `app/frontend/audio/mp3-encoder.mjs`. [mp3-encoder/README.md](mp3-encoder/README.md) says where its source is and how the module is built.

[![Every Frontier. Made by Every's Frontier team. Subscribe to Every](https://frontier.every.to/badge/v2/strip.svg)](https://every.to/subscribe?utm_source=frontier&utm_medium=readme&utm_content=ambient-town_footer)
