// A worker that writes an MP3 (mp3.ts): the encoder takes several seconds a
// minute of sound, and here the page goes on drawing meanwhile, and a hidden
// tab, whose timers the browser slows, does not slow it. Nothing here touches
// a window or an audio context.

import type { PlanarAudio } from '@kieranklaassen/live-mix'

import { encodeMp3Here, loadMp3Encoder } from './mp3'

export type Mp3Ask = PlanarAudio

export type Mp3Answer =
  | { progress: number }
  | { ok: true; bytes: ArrayBuffer }
  | { ok: false; error: string }

interface WorkerScope {
  onmessage: ((event: MessageEvent<Mp3Ask>) => void) | null
  postMessage(message: Mp3Answer, transfer?: Transferable[]): void
}

const scope = self as unknown as WorkerScope

scope.onmessage = async (event) => {
  try {
    const bytes = await encodeMp3Here(event.data, {
      createEncoder: loadMp3Encoder,
      onProgress: (progress) => scope.postMessage({ progress }),
      // Nothing to draw here: no turn to give.
      pause: async () => {},
    })
    scope.postMessage({ ok: true, bytes }, [bytes])
  } catch (error) {
    scope.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}
