/**
 * The rating engine, running entirely in the browser: the model is bundled into the page and the simulations run
 * in Web Workers on the visitor's device. Nothing is sent anywhere.
 */
import packedModel from 'virtual:hearts-model';
import { createApi, Handler, Request } from '../../../src/service/api';
import { checkModel } from '../../../src/scoring/model';
import { unpackModel } from '../../../src/scoring/model-pack';
import { BrowserPool } from './pool';

let handler: Handler | null = null;

/** Set up on first use: unpack the model and start the workers. */
function engine(): Handler {
  return (handler ??= createApi(checkModel(unpackModel(packedModel), 'the bundled model'), new BrowserPool()));
}

export async function request<T>(req: Request, body: unknown): Promise<T> {
  const r = await engine()(req, body);
  if (r.status !== 200) throw new Error((r.body as { error?: string })?.error ?? 'Rating failed');
  return r.body as T;
}
