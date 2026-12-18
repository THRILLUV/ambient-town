// What app/frontend/audio/mp3-encoder.mjs, built by script/build-mp3-encoder
// from mp3-encoder/encoder.c, gives the page. Pointers are byte offsets into
// the module's memory; read the HEAP views again after every call, since a
// call may grow the memory and replace them.

export interface Mp3EncoderModule {
  readonly HEAPF32: Float32Array
  readonly HEAPU8: Uint8Array
  /** An encoder, or 0 when the settings are refused. */
  _enc_create(inRate: number, outRate: number, channels: number, kbps: number): number
  _enc_input(encoder: number, channel: number): number
  _enc_chunk_frames(): number
  _enc_output(encoder: number): number
  /** The bytes now at `_enc_output`, or a negative error. */
  _enc_encode(encoder: number, frames: number): number
  _enc_flush(encoder: number): number
  _enc_free(encoder: number): void
}

export default function createMp3EncoderModule(): Promise<Mp3EncoderModule>
