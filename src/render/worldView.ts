import {
  BoxGeometry,
  BufferAttribute,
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
import type { Level } from '../core/world/level.ts';
import type { PieceState } from '../core/world/pieces.ts';
import type { Solid } from '../core/world/solids.ts';
import { paintFragmentShader, paintVertexShader } from './paintShader.ts';
import { createPaletteTexture } from './palette.ts';

/** Texel for everything that never moves. Pieces come after it. */
const PERMANENT = 0;

const palette = createPaletteTexture();

/** Draws a level's geometry in a single call, invisible against the white until painted. */
export class WorldView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #paint: SplatStore;
  readonly #cells: DataTexture;
  readonly #splats: DataTexture;
  readonly #pieces: DataTexture;

  constructor({ solids, pieces }: Level, paint: SplatStore) {
    this.#paint = paint;
    this.#cells = createCellTexture(paint);
    this.#splats = createSplatTexture(paint);
    this.#pieces = createPieceTexture(pieces.length);
    const { gridOrigin, gridSize } = paint;
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: paintVertexShader,
      fragmentShader: paintFragmentShader,
      uniforms: {
        uCells: { value: this.#cells },
        uSplats: { value: this.#splats },
        uPieces: { value: this.#pieces },
        uPalette: { value: palette },
        uGridOrigin: { value: new Vector3(gridOrigin.x, gridOrigin.y, gridOrigin.z) },
        uGridSize: { value: new Vector3(gridSize.x, gridSize.y, gridSize.z) },
        uCellSize: { value: CELL_SIZE },
        uReveal: { value: 0 },
        uTime: { value: 0 },
      },
    });
    const parts = [
      ...solids.map((solid) => toGeometry(solid, PERMANENT)),
      ...pieces.flatMap((piece, i) => piece.solids.map((solid) => toGeometry(solid, i + 1))),
    ];
    this.mesh = new Mesh(mergeGeometries(parts), material);
  }

  set revealed(on: boolean) {
    const { uReveal } = this.mesh.material.uniforms;
    if (uReveal) uReveal.value = on ? 1 : 0;
  }

  /** Moves the pieces, and uploads whatever paint has landed since the last frame. */
  update(pieceStates: readonly PieceState[], time: number): void {
    const { uTime } = this.mesh.material.uniforms;
    if (uTime) uTime.value = time;
    pieceStates.forEach(({ lift, stir, isPresent }, i) => {
      this.#pieces.image.data?.set([lift, stir, isPresent ? 1 : 0, 0], (i + 1) * 4);
    });
    this.#pieces.needsUpdate = true;

    const { splats, cells } = this.#paint.takeDirty();
    markDirty(this.#splats, splats);
    markDirty(this.#cells, cells);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.#cells.dispose();
    this.#splats.dispose();
    this.#pieces.dispose();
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

function createPieceTexture(count: number): DataTexture {
  const data = new Float32Array((count + 1) * 4);
  data.set([0, 0, 1, 0], PERMANENT * 4);
  return new DataTexture(data, count + 1, 1, RGBAFormat, FloatType);
}

/** Tags every vertex with the texel that says how it moves. */
function toGeometry(solid: Solid, piece: number): BufferGeometry {
  const { x, y, z } = solid.center;
  const geometry = shapeOf(solid).translate(x, y, z);
  const tags = new Float32Array(geometry.getAttribute('position').count).fill(piece);
  return geometry.setAttribute('piece', new BufferAttribute(tags, 1));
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
