import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  GLSL3,
  MathUtils,
  Mesh,
  RGBAFormat,
  RGBAIntegerFormat,
  ShaderMaterial,
  Sphere,
  UnsignedShortType,
  Vector3,
} from 'three';
import {
  CELL_SIZE,
  type DirtyRange,
  type SplatStore,
  TEXTURE_WIDTH,
} from '../../core/paint/splatStore.ts';
import { type Drop, heightOf } from '../../core/sky/drop.ts';
import type { Skyfall } from '../../core/sky/skyfall.ts';
import { createPaletteTexture } from '../palette.ts';
import { type LevelMesh, PERMANENT } from './levelMesh.ts';
import { paintFragmentShader, paintVertexShader } from './paintShader.ts';
import { ShadowUniforms } from './shadowUniforms.ts';
import type { MeshData } from './solidMesh.ts';
import { splatAtlas } from './splatAtlas.ts';

/** Seconds for a piece to fade in high above, and to fade out once it has landed. */
const APPEAR_TIME = 0.6;
const SETTLE_TIME = 0.3;

/** All of this is kept from level to level, so that the shader is compiled only once. */
const shadows = new ShadowUniforms();
const uniforms = {
  uCells: { value: null as DataTexture | null },
  uLists: { value: null as DataTexture | null },
  uSplats: { value: null as DataTexture | null },
  uPieces: { value: null as DataTexture | null },
  uShapes: { value: splatAtlas },
  uPalette: { value: createPaletteTexture() },
  uGridOrigin: { value: new Vector3() },
  uGridSize: { value: new Vector3() },
  uCellSize: { value: CELL_SIZE },
  uTime: { value: 0 },
  uReveal: { value: 0 },
  ...shadows.uniforms,
};
const material = new ShaderMaterial({
  glslVersion: GLSL3,
  vertexShader: paintVertexShader,
  fragmentShader: paintFragmentShader,
  uniforms,
});

/** Draws a level's geometry in a single call, invisible against the white unless it is falling. */
export class WorldView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #paint: SplatStore;
  readonly #cells: DataTexture;
  readonly #lists: DataTexture;
  readonly #splats: DataTexture;
  readonly #pieces: DataTexture;
  /** How many of the earliest pieces are as they will stay. Placing each of hundreds takes a while. */
  #settled = 0;
  /**
   * The furthest along of the pieces that have fallen so far. They fall in roughly the order they are
   * in, so those after it need not be drawn at all.
   */
  #lastColumn = PERMANENT;
  readonly #drawnUpTo: readonly number[];

  constructor(mesh: LevelMesh, paint: SplatStore) {
    this.#paint = paint;
    this.#cells = createIndexTexture(paint.cellData);
    this.#lists = createIndexTexture(paint.listData);
    this.#splats = createSplatTexture(paint);
    this.#pieces = createPieceTexture(mesh.drawnUpTo.length);
    uniforms.uCells.value = this.#cells;
    uniforms.uLists.value = this.#lists;
    uniforms.uSplats.value = this.#splats;
    uniforms.uPieces.value = this.#pieces;
    const { gridOrigin, gridSize } = paint;
    uniforms.uGridOrigin.value.set(gridOrigin.x, gridOrigin.y, gridOrigin.z);
    uniforms.uGridSize.value.set(gridSize.x, gridSize.y, gridSize.z);
    this.#drawnUpTo = mesh.drawnUpTo;
    this.mesh = new Mesh(toGeometry(mesh.data), material);
    // Hands, gun and door go first, so that nothing is spent on what is behind them.
    this.mesh.renderOrder = 1;
    // Three.js works this out from every corner, only to sort by it.
    this.mesh.geometry.boundingSphere = new Sphere();
    // Shapes are modelled at the origin and placed by the shader, so three.js cannot judge this.
    this.mesh.frustumCulled = false;
  }

  set revealed(on: boolean) {
    uniforms.uReveal.value = on ? 1 : 0;
  }

  /**
   * Moves the falling pieces, and uploads whatever paint has landed since the last frame. `threat` is
   * the piece that will land on the player unless they move.
   */
  update({ drops, falling }: Skyfall, time: number, threat: Drop | null): void {
    for (let i = this.#settled; i < drops.length; i++) {
      const drop = drops[i] as Drop;
      this.#place(drop, time);
      this.#lastColumn = Math.max(this.#lastColumn, drop.shape + 1);
      const isSettled = time > drop.startedAt + drop.fallTime + SETTLE_TIME;
      if (isSettled && i === this.#settled) this.#settled++;
      this.#pieces.needsUpdate = true;
    }
    this.mesh.geometry.setDrawRange(0, this.#drawnUpTo[this.#lastColumn] ?? 0);
    shadows.update(falling, time, threat);
    uniforms.uTime.value = time;

    const { splats, cells, lists } = this.#paint.takeDirty();
    markDirty(this.#splats, splats);
    markDirty(this.#cells, cells);
    markDirty(this.#lists, lists);
  }

  /** Sends all the paint to the GPU afresh, after it has forgotten everything. */
  sendAgain(): void {
    for (const texture of [this.#cells, this.#lists, this.#splats]) {
      texture.clearUpdateRanges();
      texture.needsUpdate = true;
    }
  }

  #place(drop: Drop, time: number): void {
    const { at, number, shape, startedAt, fallTime } = drop;
    const { data, width } = this.#pieces.image;
    const fadeIn = (time - startedAt) / APPEAR_TIME;
    const fadeOut = 1 - (time - startedAt - fallTime) / SETTLE_TIME;
    const grey = MathUtils.smoothstep(Math.min(fadeIn, fadeOut), 0, 1);
    const column = shape + 1;
    data?.set([at.x, at.y, at.z, heightOf(drop, time)], column * 4);
    data?.set([grey, 1, number, 0], (width + column) * 4);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.#cells.dispose();
    this.#lists.dispose();
    this.#splats.dispose();
    this.#pieces.dispose();
  }
}

function markDirty(texture: DataTexture, ranges: readonly DirtyRange[]): void {
  if (ranges.length === 0) return;
  for (const { start, count } of ranges) texture.addUpdateRange(start, count);
  texture.needsUpdate = true;
}

/**
 * Memory on the GPU starts out all zero, as a new store does. Naming a part of the texture keeps the
 * rest, megabytes of it, from being sent there for nothing.
 */
function leaveBlank(texture: DataTexture): DataTexture {
  texture.addUpdateRange(0, 4);
  texture.needsUpdate = true;
  return texture;
}

const rowsOf = (data: { length: number }): number => data.length / (TEXTURE_WIDTH * 4);

function createIndexTexture(data: Uint16Array): DataTexture {
  const texture = new DataTexture(
    data as Uint16Array<ArrayBuffer>,
    TEXTURE_WIDTH,
    rowsOf(data),
    RGBAIntegerFormat,
    UnsignedShortType,
  );
  texture.internalFormat = 'RGBA16UI';
  return leaveBlank(texture);
}

function createSplatTexture({ splatData }: SplatStore): DataTexture {
  return leaveBlank(
    new DataTexture(splatData, TEXTURE_WIDTH, rowsOf(splatData), RGBAFormat, FloatType),
  );
}

/** See `uPieces` in the shader for the layout. */
function createPieceTexture(width: number): DataTexture {
  const data = new Float32Array(width * 2 * 4);
  data.set([0, 1, 0, 0], (width + PERMANENT) * 4);
  const texture = new DataTexture(data, width, 2, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return texture;
}

function toGeometry({ positions, normals, pieces, indices }: MeshData): BufferGeometry {
  return new BufferGeometry()
    .setAttribute('position', new BufferAttribute(positions, 3))
    .setAttribute('normal', new BufferAttribute(normals, 4, true))
    .setAttribute('piece', new BufferAttribute(pieces, 1))
    .setIndex(new BufferAttribute(indices, 1));
}
