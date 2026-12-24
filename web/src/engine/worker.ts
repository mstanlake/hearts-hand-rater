/// <reference lib="webworker" />
/** One simulation worker: plays out a chunk of deals for a rating and posts the outcomes back. */
import { runRatingChunk, RatingChunk } from '../../../src/sim/rate-sim';

self.onmessage = (e: MessageEvent<{ id: number; task: RatingChunk }>) => {
  const { id, task } = e.data;
  try {
    postMessage({ id, result: runRatingChunk(task) });
  } catch (err: any) {
    postMessage({ id, error: String(err?.stack ?? err) });
  }
};
