// An MP3 of a render, for passing a piece on: a tenth of the WAV's size.
//
// The encoder is a fork of LAME that searches harder for where the bits of
// each frame do the most good, compiled to WebAssembly (mp3-encoder.mjs; how
// it is built is in mp3-encoder/README.md). It is fetched the first time an
// MP3 is asked for, so a page that never exports one never loads it. It takes
// the render's float samples as they are, so nothing is rounded to 16 bits on
// the way in.
//
// Constant bit rate at 320 kbps, the highest MP3 has: the file is for
// listening, and a listener cannot ask for the bits back. An MP3 holds 32,
// 44.1 or 48 kHz at that rate, so a render at a higher rate is brought down
// by the encoder's own resampler, to 44.1 kHz when that divides it and to 48
// otherwise.
//
// What an MP3 cannot do is start and stop on the sample: the format puts
// about 23 ms of silence in front and pads the end to a whole frame. A loop
// that has to close exactly is a WAV.
//
// Boundary rule (plan KTD-8 / R16): this module imports nothing from Inertia,
// pages, or server-derived state.

import type { PlanarAudio } from '@kieranklaassen/live-mix'

import type { Mp3Answer, Mp3Ask } from './mp3-worker'

export const MP3_BITRATE_KBPS = 320

/** The rates an MP3 holds at full bit rate (MPEG-1). */
const MP3_RATES = [32000, 44100, 48000] as const

/**
 * How much is handed to the encoder at a time: a quarter of a second at
 * 48 kHz, which the encoder takes about 30 ms over on a 2.1 GHz processor.
 * Where it runs on the page's own thread, the page draws only between two of
 * these.
 */
const CHUNK_FRAMES = 12000
/** How long the encoder runs before the page gets a turn to draw. */
const SLICE_MS = 24

/** The encoder as this module uses it; a test hands in its own. */
export interface Mp3EncoderLike {
  configure(params: {
    sampleRate: number
    channels: 1 | 2
    bitrate: number
    outputSampleRate?: number
  }): void
  /** The bytes so far. They sit in the encoder's own memory until the next call. */
  encode(samples: readonly Float32Array[]): Uint8Array
  finalize(): Uint8Array
}

export interface Mp3Options {
  /** Called with how much is encoded, 0 to 1. */
  onProgress?: (fraction: number) => void
  createEncoder?: () => Promise<Mp3EncoderLike>
  /** Lets the page draw between slices. Default: a turn of the event loop. */
  pause?: () => Promise<void>
  now?: () => number
}

/** The rate the MP3 is written at for a render at `sampleRate`. */
export function mp3SampleRate(sampleRate: number): number {
  if ((MP3_RATES as readonly number[]).includes(sampleRate)) return sampleRate
  // Below the lowest full rate the encoder picks: nothing here renders that low.
  if (sampleRate < MP3_RATES[0]) return sampleRate
  return sampleRate % 44100 === 0 ? 44100 : 48000
}

/**
 * The bit rate the MP3 of a render at `sampleRate` is written at, in kbps.
 * Only the full rates hold 320: under 32 kHz (an output device in call mode
 * runs at 16 or 24 kHz) the format's half rates stop at 160, and its quarter
 * rates, under 16 kHz, at 64. The encoder is asked for 320 all the same and
 * writes the most the rate holds.
 */
export function mp3BitrateKbps(sampleRate: number): number {
  const written = mp3SampleRate(sampleRate)
  if (written >= MP3_RATES[0]) return MP3_BITRATE_KBPS
  return written >= MP3_RATES[0] / 2 ? 160 : 64
}

/** The library's word for a call, as an error the export can show. */
function checked(what: string, result: number): number {
  if (result < 0) throw new Error(`The MP3 encoder could not ${what} (error ${result}).`)
  return result
}

/** The compiled encoder, a module of its own for each file: its memory goes with it. */
export async function loadMp3Encoder(): Promise<Mp3EncoderLike> {
  const { default: createModule } = await import('./mp3-encoder.mjs')
  const module = await createModule()
  const chunkFrames = module._enc_chunk_frames()
  let encoder = 0
  let channels = 0
  const output = (bytes: number): Uint8Array => {
    const at = module._enc_output(encoder)
    return module.HEAPU8.subarray(at, at + bytes)
  }
  return {
    configure({ sampleRate, channels: count, bitrate, outputSampleRate }) {
      encoder = module._enc_create(sampleRate, outputSampleRate ?? sampleRate, count, bitrate)
      if (encoder === 0) throw new Error(`The MP3 encoder refused ${count} channels at ${sampleRate} Hz and ${bitrate} kbps.`)
      channels = count
    },
    encode(samples) {
      const frames = samples[0]?.length ?? 0
      // The encoder's input buffers hold one chunk: more would be written past them.
      if (frames > chunkFrames) throw new Error(`The MP3 encoder takes ${chunkFrames} frames at a time, not ${frames}.`)
      for (let channel = 0; channel < channels; channel++) {
        module.HEAPF32.set(samples[channel], module._enc_input(encoder, channel) >> 2)
      }
      return output(checked('encode', module._enc_encode(encoder, frames)))
    },
    finalize() {
      // A copy before the encoder is freed: the allocator writes into what it frees.
      const last = output(checked('finish the file', module._enc_flush(encoder))).slice()
      module._enc_free(encoder)
      encoder = 0
      return last
    },
  }
}

const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * Encodes `audio` as an MP3: its first two channels, or the one it has. In a
 * browser the work is done in a worker (mp3-worker.ts), on a copy of the
 * sound; a test that hands in its own encoder, a place with no workers and a
 * page whose worker will not start have it done on this thread.
 */
export async function encodeMp3(audio: PlanarAudio, options: Mp3Options = {}): Promise<ArrayBuffer> {
  if (options.createEncoder || typeof Worker === 'undefined') return encodeMp3Here(audio, options)
  if ((audio.channels[0]?.length ?? 0) === 0) throw new Error('There is no sound to write to an MP3.')
  let worker: Worker
  try {
    worker = new Worker(new URL('./mp3-worker.ts', import.meta.url), { type: 'module', name: 'ambient-live-mp3' })
  } catch {
    // A page that may not start a worker still gets its file, on its own thread.
    return encodeMp3Here(audio, options)
  }
  try {
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      let heard = false
      worker.onmessage = (event: MessageEvent<Mp3Answer>) => {
        heard = true
        const answer = event.data
        if ('progress' in answer) options.onProgress?.(answer.progress)
        else if (answer.ok) resolve(answer.bytes)
        else reject(new Error(answer.error))
      }
      worker.onmessageerror = () => reject(new Error('The MP3 encoder gave an answer the page could not read.'))
      worker.onerror = (event) => {
        event.preventDefault()
        // A worker the browser would not start: the page's own thread writes the file.
        if (!heard) resolve(encodeMp3Here(audio, options))
        else reject(new Error(`The MP3 encoder stopped${event.message ? `: ${event.message}` : ''}.`))
      }
      const channels = audio.channels.slice(0, 2).map((channel) => channel.slice())
      const ask: Mp3Ask = { channels, sampleRate: audio.sampleRate }
      worker.postMessage(ask, channels.map((channel) => channel.buffer))
    })
  } finally {
    worker.terminate()
  }
}

/**
 * Encodes `audio` as an MP3 on this thread. The work is cut into slices with
 * a pause between them, so the page goes on drawing and can show how far it is.
 */
export async function encodeMp3Here(audio: PlanarAudio, options: Mp3Options = {}): Promise<ArrayBuffer> {
  const channels = audio.channels.slice(0, 2)
  const frames = channels[0]?.length ?? 0
  if (frames === 0) throw new Error('There is no sound to write to an MP3.')
  const now = options.now ?? (() => performance.now())
  const pause = options.pause ?? turn
  const encoder = await (options.createEncoder ?? loadMp3Encoder)()
  const outputSampleRate = mp3SampleRate(audio.sampleRate)
  encoder.configure({
    sampleRate: audio.sampleRate,
    channels: channels.length === 1 ? 1 : 2,
    bitrate: MP3_BITRATE_KBPS,
    ...(outputSampleRate === audio.sampleRate ? {} : { outputSampleRate }),
  })

  const parts: Uint8Array[] = []
  let bytes = 0
  const keep = (part: Uint8Array): void => {
    if (part.length === 0) return
    // A copy: the encoder writes its next bytes over these.
    parts.push(part.slice())
    bytes += part.length
  }

  options.onProgress?.(0)
  let sliceStart = now()
  for (let at = 0; at < frames; at += CHUNK_FRAMES) {
    const end = Math.min(frames, at + CHUNK_FRAMES)
    keep(encoder.encode(channels.map((channel) => channel.subarray(at, end))))
    if (now() - sliceStart >= SLICE_MS) {
      options.onProgress?.(end / frames)
      await pause()
      sliceStart = now()
    }
  }
  keep(encoder.finalize())
  options.onProgress?.(1)

  const file = new Uint8Array(bytes)
  let offset = 0
  for (const part of parts) {
    file.set(part, offset)
    offset += part.length
  }
  return file.buffer
}
