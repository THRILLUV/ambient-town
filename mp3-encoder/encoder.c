/*
 * The app's MP3 encoder: a flat C interface over the library in lame.h,
 * compiled to WebAssembly by script/build-mp3-encoder. app/frontend/audio/mp3.ts
 * is its only caller.
 *
 * One encoder writes one file. The page copies a chunk of each channel into
 * the float buffers enc_input hands out, calls enc_encode with the chunk's
 * length, and copies enc_output's bytes away before the next call, which
 * writes over them. enc_flush writes what the encoder still holds, and
 * enc_free lets it all go.
 *
 * Copyright (c) 2026 Kieran Klaassen. Released under the same license as the
 * library it is linked with (LGPL 2 or later; see mp3-encoder/README.md).
 */

#include <math.h>
#include <stdlib.h>

#include "lame.h"

/* How many frames enc_encode takes at a time: a second at 48 kHz. */
#define CHUNK_FRAMES 48000
/* The largest frame MPEG-1 layer III has (320 kbps at 32 kHz, padded). */
#define LARGEST_FRAME_BYTES 1441

typedef struct {
  lame_t lame;
  int channels;
  float *input[2];
  unsigned char *output;
  int output_bytes;
} encoder;

/*
 * Returns an encoder, or NULL when the library refuses the settings or
 * memory runs out. out_rate equal to in_rate keeps the rate; another rate
 * is reached by the library's own resampler.
 */
encoder *enc_create(int in_rate, int out_rate, int channels, int kbps) {
  if (channels != 1 && channels != 2) return NULL;
  encoder *enc = calloc(1, sizeof(encoder));
  if (!enc) return NULL;
  enc->channels = channels;
  /*
   * What a chunk can come to, as lame.h sizes it (1.25 times the frames and
   * 7200 bytes), and what the flush returns besides: the frames the encoder
   * looks ahead over, and the ones it still holds.
   */
  enc->output_bytes = CHUNK_FRAMES * 5 / 4 + 7200 + (LAME_FLAME_LOOKAHEAD_FRAMES + 16) * LARGEST_FRAME_BYTES;
  enc->output = malloc(enc->output_bytes);
  for (int c = 0; c < channels; c++) enc->input[c] = malloc(CHUNK_FRAMES * sizeof(float));
  enc->lame = lame_init();
  if (!enc->output || !enc->input[0] || (channels == 2 && !enc->input[1]) || !enc->lame) goto fail;

  lame_set_in_samplerate(enc->lame, in_rate);
  if (out_rate != in_rate) lame_set_out_samplerate(enc->lame, out_rate);
  lame_set_num_channels(enc->lame, channels);
  lame_set_mode(enc->lame, channels == 1 ? MONO : JOINT_STEREO);
  lame_set_VBR(enc->lame, vbr_off);
  lame_set_brate(enc->lame, kbps);
  lame_set_quality(enc->lame, 2);
  /* No Info frame in front: the file is its sound's frames and nothing else. */
  lame_set_bWriteVbrTag(enc->lame, 0);
  if (lame_init_params(enc->lame) < 0) goto fail;
  return enc;

fail:
  if (enc->lame) lame_close(enc->lame);
  free(enc->output);
  free(enc->input[0]);
  free(enc->input[1]);
  free(enc);
  return NULL;
}

/* The buffer channel `channel` of the next chunk is written into. */
float *enc_input(encoder *enc, int channel) { return enc->input[channel]; }

int enc_chunk_frames(void) { return CHUNK_FRAMES; }

unsigned char *enc_output(encoder *enc) { return enc->output; }

/*
 * Encodes `frames` frames of the input buffers. Returns how many bytes
 * enc_output now holds, or a negative number the library gave as an error.
 * A sample that is not a finite number is written as silence: the library
 * would refuse the whole chunk for it.
 */
int enc_encode(encoder *enc, int frames) {
  if (frames < 0 || frames > CHUNK_FRAMES) return -100;
  for (int c = 0; c < enc->channels; c++) {
    float *samples = enc->input[c];
    for (int i = 0; i < frames; i++)
      if (!isfinite(samples[i])) samples[i] = 0.0f;
  }
  float *right = enc->channels == 2 ? enc->input[1] : enc->input[0];
  return lame_encode_buffer_ieee_float(enc->lame, enc->input[0], right, frames, enc->output, enc->output_bytes);
}

/* Writes what the encoder still holds; as enc_encode, a length or an error. */
int enc_flush(encoder *enc) { return lame_encode_flush(enc->lame, enc->output, enc->output_bytes); }

void enc_free(encoder *enc) {
  if (!enc) return;
  lame_close(enc->lame);
  free(enc->output);
  free(enc->input[0]);
  free(enc->input[1]);
  free(enc);
}
