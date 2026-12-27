import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';

const TYPEFACE = 'system-ui, sans-serif';
/** About twice what a headset can show at reading distance, which mipmaps then bring down cleanly. */
const PIXELS_PER_METRE = 1200;
const ANISOTROPY = 8;

/** Words hanging in the world: a flat panel that is drawn on in metres, from its top left corner. */
export class TextPanel {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly width: number;
  readonly height: number;
  readonly #canvas = document.createElement('canvas');
  readonly #texture: CanvasTexture;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.#canvas.width = Math.round(width * PIXELS_PER_METRE);
    this.#canvas.height = Math.round(height * PIXELS_PER_METRE);
    this.#texture = new CanvasTexture(this.#canvas);
    this.#texture.colorSpace = SRGBColorSpace;
    this.#texture.anisotropy = ANISOTROPY;
    this.#texture.minFilter = LinearMipmapLinearFilter;
    this.#texture.magFilter = LinearFilter;
    this.mesh = new Mesh(
      new PlaneGeometry(width, height),
      new MeshBasicMaterial({ map: this.#texture, transparent: true, depthWrite: false }),
    );
  }

  /** Clears the panel and draws on it afresh. */
  draw(paint: (context: CanvasRenderingContext2D) => void): void {
    const context = this.#canvas.getContext('2d');
    if (!context) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    context.scale(PIXELS_PER_METRE, PIXELS_PER_METRE);
    paint(context);
    this.#texture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.#texture.dispose();
  }
}

export const font = (weight: number, metres: number): string => `${weight} ${metres}px ${TYPEFACE}`;
