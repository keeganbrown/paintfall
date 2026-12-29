import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import { ATLAS_SIZE, bakeSplatShapes, SHAPE_COUNT } from '../../core/paint/splatRelief.ts';

/** See `bakeSplatShapes`. It is blank, and so is any paint, until `splatAtlasReady`. */
export const splatAtlas = createSplatAtlas();

/** Working the shapes out takes long enough to be noticed, so it is done out of the way. */
export const splatAtlasReady = new Promise<void>((resolve) => {
  const worker = new Worker(new URL('./splatAtlasWorker.ts', import.meta.url), { type: 'module' });
  const finish = (shapes: Uint8Array<ArrayBuffer>): void => {
    splatAtlas.image.data = shapes;
    splatAtlas.needsUpdate = true;
    worker.terminate();
    resolve();
  };
  worker.onmessage = ({ data }: MessageEvent<Uint8Array<ArrayBuffer>>) => finish(data);
  // The file may be gone, if the page is older than the latest release. A pause beats no paint.
  worker.onerror = () => finish(bakeSplatShapes());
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
