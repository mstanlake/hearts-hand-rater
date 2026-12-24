/** Reading the model file from disk (Node only: the CLI and tests). The browser gets the model bundled in. */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { ModelFile, checkModel } from './model.js';

export function defaultModelPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [resolve(here, '../../../data/model/model.json'), resolve(here, '../../data/model/model.json')]) if (existsSync(p)) return p;
  return resolve(here, '../../../data/model/model.json');
}

export function loadModel(path = defaultModelPath()): ModelFile {
  if (!existsSync(path)) throw new Error(`No model at ${path}. Run "npm run hearts -- datagen" then "npm run hearts -- fit" first.`);
  return checkModel(JSON.parse(readFileSync(path, 'utf8')), path);
}
