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
  UnsignedShortType,
  Vector3,
} from 'three';
import {
  CELL_SIZE,
  type DirtyRange,
  type SplatStore,
  TEXTURE_WIDTH,
} from '../core/paint/splatStore.ts';
import type { Level } from '../core/world/level.ts';
import { type Drop, heightOf, type Skyfall } from '../core/world/skyfall.ts';
import { paintFragmentShader, paintVertexShader } from './paintShader.ts';
import { createPaletteTexture } from './palette.ts';
import { ShadowUniforms } from './shadowUniforms.ts';
import { MeshBuilder, type MeshData } from './solidMesh.ts';
import { createSplatAtlas } from './splatAtlas.ts';

/** Column for what was there from the start. Shapes that fall come after it. */
const PERMANENT = 0;
/** Seconds for a piece to fade in high above, and to fade out once it has landed. */
const APPEAR_TIME = 0.6;
const SETTLE_TIME = 0.3;

const palette = createPaletteTexture();
const splatShapes = createSplatAtlas();

/** Draws a level's geometry in a single call, invisible against the white unless it is falling. */
export class WorldView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #paint: SplatStore;
  readonly #cells: DataTexture;
  readonly #splats: DataTexture;
  readonly #pieces: DataTexture;
  readonly #shadows = new ShadowUniforms();
  /** Per column of the pieces' texture: where in the mesh that piece ends. */
  readonly #drawnUpTo: number[];

  constructor({ solids, shapes }: Level, paint: SplatStore) {
    this.#paint = paint;
    this.#cells = createCellTexture(paint);
    this.#splats = createSplatTexture(paint);
    this.#pieces = createPieceTexture(shapes.length);
    const { gridOrigin, gridSize } = paint;
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: paintVertexShader,
      fragmentShader: paintFragmentShader,
      uniforms: {
        uCells: { value: this.#cells },
        uSplats: { value: this.#splats },
        uPieces: { value: this.#pieces },
        uShapes: { value: splatShapes },
        uPalette: { value: palette },
        uGridOrigin: { value: new Vector3(gridOrigin.x, gridOrigin.y, gridOrigin.z) },
        uGridSize: { value: new Vector3(gridSize.x, gridSize.y, gridSize.z) },
        uCellSize: { value: CELL_SIZE },
        uTime: { value: 0 },
        uReveal: { value: 0 },
        ...this.#shadows.uniforms,
      },
    });
    const builder = new MeshBuilder();
    for (const solid of solids) builder.add(solid, PERMANENT);
    this.#drawnUpTo = [builder.indexCount];
    shapes.forEach((shape, i) => {
      for (const solid of shape) builder.add(solid, i + 1);
      this.#drawnUpTo.push(builder.indexCount);
    });
    this.mesh = new Mesh(toGeometry(builder.finish()), material);
    // Shapes are modelled at the origin and placed by the shader, so three.js cannot judge this.
    this.mesh.frustumCulled = false;
  }

  set revealed(on: boolean) {
    const { uReveal } = this.mesh.material.uniforms;
    if (uReveal) uReveal.value = on ? 1 : 0;
  }

  /**
   * Moves the falling pieces, and uploads whatever paint has landed since the last frame. `threat` is
   * the piece that will land on the player unless they move.
   */
  update({ drops, falling }: Skyfall, time: number, threat: Drop | null): void {
    for (const drop of drops) this.#place(drop, time);
    this.#pieces.needsUpdate = true;
    // Pieces fall in roughly the order they are in, so those after the last need not be drawn at all.
    const lastColumn = drops.reduce((last, { shape }) => Math.max(last, shape + 1), PERMANENT);
    this.mesh.geometry.setDrawRange(0, this.#drawnUpTo[lastColumn] ?? 0);
    this.#shadows.update(falling, time, threat);
    const { uTime } = this.mesh.material.uniforms;
    if (uTime) uTime.value = time;

    const { splats, cells } = this.#paint.takeDirty();
    markDirty(this.#splats, splats);
    markDirty(this.#cells, cells);
  }

  #place(drop: Drop, time: number): void {
    const { at, shape, startedAt, fallTime, paintBefore } = drop;
    const { data, width } = this.#pieces.image;
    const fadeIn = (time - startedAt) / APPEAR_TIME;
    const fadeOut = 1 - (time - startedAt - fallTime) / SETTLE_TIME;
    const grey = MathUtils.smoothstep(Math.min(fadeIn, fadeOut), 0, 1);
    data?.set([at.x, at.y, at.z, heightOf(drop, time)], (shape + 1) * 4);
    data?.set([grey, paintBefore, 1, 0], (width + shape + 1) * 4);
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

/** See `uPieces` in the shader for the layout. */
function createPieceTexture(count: number): DataTexture {
  const width = count + 1;
  const data = new Float32Array(width * 2 * 4);
  data.set([0, 0, 1, 0], (width + PERMANENT) * 4);
  return new DataTexture(data, width, 2, RGBAFormat, FloatType);
}

function toGeometry({ positions, normals, pieces, indices }: MeshData): BufferGeometry {
  return new BufferGeometry()
    .setAttribute('position', new BufferAttribute(positions, 3))
    .setAttribute('normal', new BufferAttribute(normals, 4, true))
    .setAttribute('piece', new BufferAttribute(pieces, 1))
    .setIndex(new BufferAttribute(indices, 1));
}
