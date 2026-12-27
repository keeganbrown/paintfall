import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import { ATLAS_SIZE, SHAPE_COUNT } from '../core/paint/splatRelief.ts';

/** See `bakeSplatShapes`. It is blank, and so is any paint, until `splatAtlasReady`. */
export const splatAtlas = createSplatAtlas();

/** Working the shapes out takes long enough to be noticed, so it is done out of the way. */
export const splatAtlasReady = new Promise<void>((resolve) => {
  const worker = new Worker(new URL('./splatAtlasWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<Uint8Array<ArrayBuffer>>) => {
    splatAtlas.image.data = data;
    splatAtlas.needsUpdate = true;
    worker.terminate();
    resolve();
  };
});

function createSplatAtlas(): DataArrayTexture {
  const blank = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * SHAPE_COUNT * 4);
  const texture = new DataArrayTexture(blank, ATLAS_SIZE, ATLAS_SIZE, SHAPE_COUNT);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
