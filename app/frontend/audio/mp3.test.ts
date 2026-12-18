// The MP3 of a render: what the encoder is asked for, that its output is
// kept whole, and that the real encoder writes a file a player reads.

import { afterEach, describe, expect, it, vi } from 'vitest'

import { MP3_BITRATE_KBPS, encodeMp3, loadMp3Encoder, mp3BitrateKbps, mp3SampleRate, type Mp3EncoderLike } from './mp3'
import type { Mp3Answer, Mp3Ask } from './mp3-worker'

const SAMPLE_RATE = 48000

function sine(frames: number, hz: number, level = 0.5): Float32Array {
  return Float32Array.from({ length: frames }, (_, frame) =>
    level * Math.sin((2 * Math.PI * hz * frame) / SAMPLE_RATE),
  )
}

/** An encoder that writes, per call, one byte for each second it was given, into memory it reuses. */
function fakeEncoder() {
  const memory = new Uint8Array(64)
  const calls: { channels: number; frames: number }[] = []
  let configured: Parameters<Mp3EncoderLike['configure']>[0] | null = null
  let next = 1
  const encoder: Mp3EncoderLike = {
    configure: (params) => {
      configured = params
    },
    encode: (samples) => {
      calls.push({ channels: samples.length, frames: samples[0].length })
      memory[0] = next
      next += 1
      return memory.subarray(0, 1)
    },
    finalize: () => {
      memory[0] = 255
      memory[1] = 254
      return memory.subarray(0, 2)
    },
  }
  return { encoder, calls, configured: () => configured }
}

describe('mp3SampleRate', () => {
  it('keeps a rate an MP3 holds and brings a higher one down to the nearest it divides into', () => {
    expect(mp3SampleRate(48000)).toBe(48000)
    expect(mp3SampleRate(44100)).toBe(44100)
    expect(mp3SampleRate(32000)).toBe(32000)
    expect(mp3SampleRate(96000)).toBe(48000)
    expect(mp3SampleRate(192000)).toBe(48000)
    expect(mp3SampleRate(88200)).toBe(44100)
    expect(mp3SampleRate(176400)).toBe(44100)
  })
})

describe('encodeMp3', () => {
  it('hands the render over a quarter of a second at a time and keeps every byte the encoder gave, in order', async () => {
    const fake = fakeEncoder()
    const frames = 0.625 * SAMPLE_RATE
    const file = await encodeMp3(
      { channels: [sine(frames, 220), sine(frames, 330)], sampleRate: SAMPLE_RATE },
      { createEncoder: async () => fake.encoder },
    )
    expect(fake.configured()).toEqual({ sampleRate: SAMPLE_RATE, channels: 2, bitrate: MP3_BITRATE_KBPS })
    expect(fake.calls).toEqual([
      { channels: 2, frames: SAMPLE_RATE / 4 },
      { channels: 2, frames: SAMPLE_RATE / 4 },
      { channels: 2, frames: SAMPLE_RATE / 8 },
    ])
    // The encoder wrote each answer over the last: a copy of each was taken in time.
    expect([...new Uint8Array(file)]).toEqual([1, 2, 3, 255, 254])
  })

  it('writes one channel as mono and no more than two', async () => {
    const mono = fakeEncoder()
    await encodeMp3(
      { channels: [sine(100, 220)], sampleRate: SAMPLE_RATE },
      { createEncoder: async () => mono.encoder },
    )
    expect(mono.configured()?.channels).toBe(1)
    const wide = fakeEncoder()
    await encodeMp3(
      { channels: [sine(100, 220), sine(100, 220), sine(100, 220)], sampleRate: SAMPLE_RATE },
      { createEncoder: async () => wide.encoder },
    )
    expect(wide.configured()?.channels).toBe(2)
    expect(wide.calls[0].channels).toBe(2)
  })

  it('asks for a rate an MP3 holds when the render is above it', async () => {
    const fake = fakeEncoder()
    await encodeMp3(
      { channels: [new Float32Array(960).fill(0.1)], sampleRate: 96000 },
      { createEncoder: async () => fake.encoder },
    )
    expect(fake.configured()).toMatchObject({ sampleRate: 96000, outputSampleRate: 48000 })
  })

  it('says how far it is and lets the page draw in between', async () => {
    const fake = fakeEncoder()
    const told: number[] = []
    let pauses = 0
    let clock = 0
    await encodeMp3(
      { channels: [sine(SAMPLE_RATE, 220)], sampleRate: SAMPLE_RATE },
      {
        createEncoder: async () => fake.encoder,
        onProgress: (fraction) => told.push(fraction),
        // Every quarter of a second of sound takes the encoder 30 ms: a pause after each.
        now: () => (clock += 30),
        pause: async () => {
          pauses += 1
        },
      },
    )
    expect(told).toEqual([0, 0.25, 0.5, 0.75, 1, 1])
    expect(pauses).toBe(4)
  })

  it('has no file for nothing', async () => {
    const fake = fakeEncoder()
    await expect(
      encodeMp3({ channels: [new Float32Array(0)], sampleRate: SAMPLE_RATE }, { createEncoder: async () => fake.encoder }),
    ).rejects.toThrow(/no sound/)
  })

  it('writes MPEG-1 layer III frames at 320 kbps with the real encoder', async () => {
    const seconds = 2
    const frames = seconds * SAMPLE_RATE
    const file = new Uint8Array(
      await encodeMp3({ channels: [sine(frames, 220), sine(frames, 277)], sampleRate: SAMPLE_RATE }),
    )
    // Frame sync, MPEG-1, layer III; then 320 kbps at 48 kHz.
    expect(file[0]).toBe(0xff)
    expect(file[1] & 0xfe).toBe(0xfa)
    expect(file[2] >> 4).toBe(0b1110)
    expect((file[2] >> 2) & 0b11).toBe(0b01)
    // 320 kbps is 40,000 bytes a second, in frames of 960: the sound, the encoder's delay and its padding.
    expect(file.length % 960).toBe(0)
    expect(file.length).toBeGreaterThanOrEqual(seconds * 40_000)
    expect(file.length).toBeLessThan(seconds * 40_000 + 4 * 960)
  })

  it('writes one channel as a mono file and a 96 kHz render at 48 kHz with the real encoder', async () => {
    const mono = new Uint8Array(await encodeMp3({ channels: [sine(SAMPLE_RATE, 220)], sampleRate: SAMPLE_RATE }))
    // The top two bits of the fourth byte are the channel mode: 11 is one channel.
    expect(mono[3] >> 6).toBe(0b11)
    const rate = 96000
    const tone = Float32Array.from({ length: rate }, (_, frame) => 0.5 * Math.sin((2 * Math.PI * 220 * frame) / rate))
    const brought = new Uint8Array(await encodeMp3({ channels: [tone, tone], sampleRate: rate }))
    // Bits 3 and 2 of the third byte are the rate: 01 is 48 kHz in MPEG-1.
    expect((brought[2] >> 2) & 0b11).toBe(0b01)
    expect(brought.length % 960).toBe(0)
    expect(brought.length).toBeGreaterThanOrEqual(40_000)
  })

  it('writes a sample that is not a number as silence and still writes the whole file', async () => {
    const frames = 2 * SAMPLE_RATE
    const left = sine(frames, 220)
    const right = sine(frames, 277)
    left[1000] = Number.NaN
    right[50_000] = Number.POSITIVE_INFINITY
    left[70_000] = Number.NEGATIVE_INFINITY
    const file = new Uint8Array(await encodeMp3({ channels: [left, right], sampleRate: SAMPLE_RATE }))
    expect(file[0]).toBe(0xff)
    expect(file.length % 960).toBe(0)
    expect(file.length).toBeGreaterThanOrEqual(2 * 40_000)
  })

  it('writes the same bytes for the same render twice', async () => {
    const render = { channels: [sine(SAMPLE_RATE, 220), sine(SAMPLE_RATE, 330, 0.3)], sampleRate: SAMPLE_RATE }
    const first = new Uint8Array(await encodeMp3(render))
    const second = new Uint8Array(await encodeMp3(render))
    expect(second).toEqual(first)
  })

  // Under 32 kHz the format has no 320 kbps: the real encoder writes the most the rate holds, and
  // `mp3BitrateKbps` is what is said of the file, so the two are held together here.
  it('names the bit rate the real encoder writes at each rate a device may run at', async () => {
    /** kbps by the header's index: MPEG-1 layer III, then MPEG-2 and 2.5 layer III. */
    const FULL = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
    const HALF = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
    const written: Record<number, number> = {}
    for (const rate of [48000, 44100, 32000, 24000, 22050, 16000, 8000]) {
      const tone = Float32Array.from({ length: rate }, (_, frame) => 0.5 * Math.sin((2 * Math.PI * 220 * frame) / rate))
      const file = new Uint8Array(await encodeMp3({ channels: [tone, tone], sampleRate: rate }))
      expect(file[0], `${rate}`).toBe(0xff)
      // Bits 4 and 3 of the second byte are the version: 11 is MPEG-1, anything else a lower one.
      const table = ((file[1] >> 3) & 0b11) === 0b11 ? FULL : HALF
      written[rate] = table[file[2] >> 4]
    }
    expect(written).toEqual({ 48000: 320, 44100: 320, 32000: 320, 24000: 160, 22050: 160, 16000: 160, 8000: 64 })
    for (const [rate, kbps] of Object.entries(written)) expect(mp3BitrateKbps(Number(rate)), rate).toBe(kbps)
    expect(mp3BitrateKbps(96000)).toBe(MP3_BITRATE_KBPS)
  })
})

/** A stand-in for the browser's worker: it answers as it is told, or does not start. */
function stubWorker(behave: 'answer' | 'refuse-answer' | 'throw' | 'fail-to-start') {
  const seen: { ask?: Mp3Ask; transfer?: Transferable[]; terminated: number } = { terminated: 0 }
  class FakeWorker {
    onmessage: ((event: { data: Mp3Answer }) => void) | null = null
    onmessageerror: (() => void) | null = null
    onerror: ((event: { message: string; preventDefault(): void }) => void) | null = null
    constructor() {
      if (behave === 'throw') throw new Error('workers are not allowed here')
    }
    postMessage(ask: Mp3Ask, transfer: Transferable[]) {
      seen.ask = ask
      seen.transfer = transfer
      queueMicrotask(() => {
        if (behave === 'fail-to-start') {
          this.onerror?.({ message: 'blocked', preventDefault() {} })
          return
        }
        this.onmessage?.({ data: { progress: 0.5 } })
        if (behave === 'answer') this.onmessage?.({ data: { ok: true, bytes: new Uint8Array([0xff, 0xfb, 7]).buffer } })
        else this.onmessage?.({ data: { ok: false, error: 'The MP3 encoder could not encode (error -1).' } })
      })
    }
    terminate() {
      seen.terminated += 1
    }
  }
  vi.stubGlobal('Worker', FakeWorker)
  return seen
}

describe('encodeMp3 in a worker', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('hands the worker a copy of the sound, passes on how far it is, and gives back its file', async () => {
    const seen = stubWorker('answer')
    const left = sine(1000, 220)
    const told: number[] = []
    const file = await encodeMp3({ channels: [left, sine(1000, 330), sine(1000, 440)], sampleRate: SAMPLE_RATE }, {
      onProgress: (fraction) => told.push(fraction),
    })
    expect([...new Uint8Array(file)]).toEqual([0xff, 0xfb, 7])
    expect(told).toEqual([0.5])
    expect(seen.ask?.channels).toHaveLength(2)
    expect(seen.ask?.sampleRate).toBe(SAMPLE_RATE)
    // The render keeps its own sound: what went over is a copy.
    expect(seen.transfer).not.toContain(left.buffer)
    expect(left.length).toBe(1000)
    expect(seen.terminated).toBe(1)
  })

  it('says what the worker could not do, and lets the worker go', async () => {
    const seen = stubWorker('refuse-answer')
    await expect(encodeMp3({ channels: [sine(1000, 220)], sampleRate: SAMPLE_RATE })).rejects.toThrow(/could not encode/)
    expect(seen.terminated).toBe(1)
  })

  it.each(['throw', 'fail-to-start'] as const)('writes the file on this thread when the worker will not start (%s)', async (behave) => {
    stubWorker(behave)
    const file = new Uint8Array(await encodeMp3({ channels: [sine(SAMPLE_RATE / 4, 220)], sampleRate: SAMPLE_RATE }))
    expect(file[0]).toBe(0xff)
    expect(file.length % 960).toBe(0)
  })

  it('has no file for nothing, and starts no worker for it', async () => {
    const seen = stubWorker('answer')
    await expect(encodeMp3({ channels: [new Float32Array(0)], sampleRate: SAMPLE_RATE })).rejects.toThrow(/no sound/)
    expect(seen.ask).toBeUndefined()
  })
})

describe('the compiled encoder', () => {
  it('refuses a chunk larger than its input buffers, and channels it cannot write', async () => {
    const encoder = await loadMp3Encoder()
    expect(() => encoder.configure({ sampleRate: SAMPLE_RATE, channels: 3 as 2, bitrate: MP3_BITRATE_KBPS })).toThrow(/refused 3 channels/)
    encoder.configure({ sampleRate: SAMPLE_RATE, channels: 1, bitrate: MP3_BITRATE_KBPS })
    expect(() => encoder.encode([new Float32Array(SAMPLE_RATE + 1)])).toThrow(/takes 48000 frames at a time, not 48001/)
    expect(encoder.encode([new Float32Array(SAMPLE_RATE)])).toBeInstanceOf(Uint8Array)
  })
})
