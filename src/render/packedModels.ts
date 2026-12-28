import type { BufferGeometry } from 'three';
import { createGunBody, createTrigger } from './gunGeometry.ts';
import { createHandGeometry } from './handGeometry.ts';

export const MODEL_NAMES = ['hand', 'gunBody', 'trigger'] as const;
export type ModelName = (typeof MODEL_NAMES)[number];

type Values = Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>;

/** A model as plain arrays, as nothing else can be handed over by a worker. */
type PackedModel = Readonly<{
  attributes: readonly Readonly<{ name: string; values: Values; size: number }>[];
  index: Uint16Array<ArrayBuffer>;
}>;
export type PackedModels = Readonly<Record<ModelName, PackedModel>>;

export const buildModels = (): PackedModels => ({
  hand: packed(createHandGeometry()),
  gunBody: packed(createGunBody()),
  trigger: packed(createTrigger()),
});

export const buffersOf = (models: PackedModels): ArrayBuffer[] =>
  MODEL_NAMES.flatMap((name) => {
    const { attributes, index } = models[name];
    return [index.buffer, ...attributes.map(({ values }) => values.buffer)];
  });

function packed(geometry: BufferGeometry): PackedModel {
  const attributes = Object.entries(geometry.attributes).map(([name, { array, itemSize }]) => ({
    name,
    values: array as Values,
    size: itemSize,
  }));
  return { attributes, index: Uint16Array.from(geometry.getIndex()?.array ?? []) };
}
