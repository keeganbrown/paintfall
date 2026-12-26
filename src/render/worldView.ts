import {
  BoxGeometry,
  type BufferGeometry,
  CylinderGeometry,
  DataTexture,
  FloatType,
  GLSL3,
  Mesh,
  RGBAFormat,
  RGBAIntegerFormat,
  ShaderMaterial,
  SphereGeometry,
  UnsignedShortType,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CELL_SIZE,
  type DirtyRange,
  type SplatStore,
  TEXTURE_WIDTH,
} from '../core/paint/splatStore.ts';
import type { Solid } from '../core/world/solids.ts';
import { paintFragmentShader, paintVertexShader } from './paintShader.ts';
import { createPaletteTexture } from './palette.ts';

const palette = createPaletteTexture();

/** Draws a level's geometry in a single call, invisible against the white until painted. */
export class WorldView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #paint: SplatStore;
  readonly #cells: DataTexture;
  readonly #splats: DataTexture;

  constructor(solids: readonly Solid[], paint: SplatStore) {
    this.#paint = paint;
    this.#cells = createCellTexture(paint);
    this.#splats = createSplatTexture(paint);
    const { gridOrigin, gridSize } = paint;
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: paintVertexShader,
      fragmentShader: paintFragmentShader,
      uniforms: {
        uCells: { value: this.#cells },
        uSplats: { value: this.#splats },
        uPalette: { value: palette },
        uGridOrigin: { value: new Vector3(gridOrigin.x, gridOrigin.y, gridOrigin.z) },
        uGridSize: { value: new Vector3(gridSize.x, gridSize.y, gridSize.z) },
        uCellSize: { value: CELL_SIZE },
        uReveal: { value: 0 },
      },
    });
    this.mesh = new Mesh(mergeGeometries(solids.map(toGeometry)), material);
  }

  set revealed(on: boolean) {
    const { uReveal } = this.mesh.material.uniforms;
    if (uReveal) uReveal.value = on ? 1 : 0;
  }

  /** Uploads whatever paint has landed since the last frame. */
  update(): void {
    const { splats, cells } = this.#paint.takeDirty();
    markDirty(this.#splats, splats);
    markDirty(this.#cells, cells);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.#cells.dispose();
    this.#splats.dispose();
  }
}

function markDirty(texture: DataTexture, ranges: readonly DirtyRange[]): void {
  if (ranges.length === 0) return;
  for (const { start, count } of ranges) texture.addUpdateRange(start, count);
  texture.needsUpdate = true;
}

const rowsOf = (data: { length: number }): number => data.length / (TEXTURE_WIDTH * 4);

function createCellTexture({ cellData }: SplatStore): DataTexture {
  const texture = new DataTexture(
    cellData as Uint16Array<ArrayBuffer>,
    TEXTURE_WIDTH,
    rowsOf(cellData),
    RGBAIntegerFormat,
    UnsignedShortType,
  );
  texture.internalFormat = 'RGBA16UI';
  texture.needsUpdate = true;
  return texture;
}

function createSplatTexture({ splatData }: SplatStore): DataTexture {
  const texture = new DataTexture(
    splatData,
    TEXTURE_WIDTH,
    rowsOf(splatData),
    RGBAFormat,
    FloatType,
  );
  texture.needsUpdate = true;
  return texture;
}

function toGeometry(solid: Solid): BufferGeometry {
  const { x, y, z } = solid.center;
  return shapeOf(solid).translate(x, y, z);
}

function shapeOf(solid: Solid): BufferGeometry {
  switch (solid.kind) {
    case 'box': {
      const { x, y, z } = solid.half;
      return new BoxGeometry(2 * x, 2 * y, 2 * z).rotateY(solid.yaw);
    }
    case 'cylinder':
      return new CylinderGeometry(solid.radius, solid.radius, 2 * solid.halfHeight, 40);
    case 'sphere':
      return new SphereGeometry(solid.radius, 48, 32);
  }
}
