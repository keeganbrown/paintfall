import { BufferAttribute, BufferGeometry } from 'three';
import { buildModels, MODEL_NAMES, type ModelName, type PackedModels } from './packedModels.ts';

/** The player's hands and gun. There is nothing to them until `bodyModelsReady`, and then all of it. */
export const bodyModels: Readonly<Record<ModelName, BufferGeometry>> = {
  hand: placeholder(),
  gunBody: placeholder(),
  trigger: placeholder(),
};

/** Sculpting them takes long enough to be noticed, so it is done out of the way. */
export const bodyModelsReady = new Promise<void>((resolve) => {
  const worker = new Worker(new URL('./bodyModelsWorker.ts', import.meta.url), { type: 'module' });
  const finish = (models: PackedModels): void => {
    for (const name of MODEL_NAMES) unpack(models[name], bodyModels[name]);
    worker.terminate();
    resolve();
  };
  worker.onmessage = ({ data }: MessageEvent<PackedModels>) => finish(data);
  // The file may be gone, if the page is older than the latest release. A pause beats no hands.
  worker.onerror = () => finish(buildModels());
});

/**
 * A single point. Shaders are compiled before the models come, and three.js would compile them again
 * if what it saw then had no normals.
 */
function placeholder(): BufferGeometry {
  const nowhere = new BufferAttribute(new Float32Array(3), 3);
  return new BufferGeometry().setAttribute('position', nowhere).setAttribute('normal', nowhere);
}

function unpack({ attributes, index }: PackedModels[ModelName], into: BufferGeometry): void {
  for (const { name, values, size } of attributes) {
    into.setAttribute(name, new BufferAttribute(values, size));
  }
  into.setIndex(new BufferAttribute(index, 1));
  // It may have been measured already, while there was nothing there.
  into.boundingSphere = null;
}
