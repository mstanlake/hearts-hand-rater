import { parentPort } from 'node:worker_threads';
import { runTournamentChunk } from './tournament.js';
import { runDatagenChunk } from './datagen.js';
import { runRatingChunk } from './rate-sim.js';
import { runLabelChunk } from './labels.js';

parentPort!.on('message', ({ id, task }: { id: number; task: any }) => {
  try {
    let result: any;
    switch (task.kind) {
      case 'tournament': result = runTournamentChunk(task); break;
      case 'datagen': result = runDatagenChunk(task); break;
      case 'rate': result = runRatingChunk(task); break;
      case 'label': result = runLabelChunk(task); break;
      default: throw new Error(`unknown task ${task.kind}`);
    }
    parentPort!.postMessage({ id, result });
  } catch (e: any) {
    parentPort!.postMessage({ id, error: String(e?.stack ?? e) });
  }
});
