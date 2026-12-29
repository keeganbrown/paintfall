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
const PIXELS_PER_MM = 1.2;
const MM = 1 / 1000;
/** As near to nothing as a canvas can hold. */
const TRACE_OF_WHITE = 'rgb(255 255 255 / 0.005)';
const ANISOTROPY = 8;

/**
 * Words hanging in the world, on a flat clear panel. Everything on it is measured in millimetres from
 * the top left corner, since browsers space letters badly at sizes much under a pixel.
 */
export class TextPanel {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly width: number;
  readonly height: number;
  readonly #canvas = document.createElement('canvas');
  readonly #texture: CanvasTexture;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.#canvas.width = Math.round(width * PIXELS_PER_MM);
    this.#canvas.height = Math.round(height * PIXELS_PER_MM);
    this.#texture = new CanvasTexture(this.#canvas);
    this.#texture.colorSpace = SRGBColorSpace;
    this.#texture.anisotropy = ANISOTROPY;
    this.#texture.minFilter = LinearMipmapLinearFilter;
    this.#texture.magFilter = LinearFilter;
    this.mesh = new Mesh(
      new PlaneGeometry(width * MM, height * MM),
      new MeshBasicMaterial({ map: this.#texture, transparent: true, depthWrite: false }),
    );
  }

  /** Clears the panel and draws on it afresh. */
  draw(paint: (context: CanvasRenderingContext2D) => void): void {
    const context = this.#canvas.getContext('2d');
    if (!context) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    // Clear pixels are black underneath, which would show as a grey fringe round anything white.
    context.fillStyle = TRACE_OF_WHITE;
    context.fillRect(0, 0, this.#canvas.width, this.#canvas.height);
    context.scale(PIXELS_PER_MM, PIXELS_PER_MM);
    paint(context);
    this.#texture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.#texture.dispose();
  }
}

export const font = (weight: number, size: number): string => `${weight} ${size}px ${TYPEFACE}`;

export const INK_ON_PAGE = '#15141a';
export const QUIET_ON_PAGE = '#4b4956';

/** A margin of white round each letter: unseen on white, and it keeps words legible over paint. */
const HALO = 0.18;

/** Writes with the font and alignment already set on the context. */
export function writeLine(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  baseline: number,
  colour: string,
): void {
  context.lineJoin = 'round';
  context.lineWidth = Number.parseFloat(context.font.split(' ')[1] ?? '0') * HALO;
  context.strokeStyle = '#fff';
  context.strokeText(text, x, baseline);
  context.fillStyle = colour;
  context.fillText(text, x, baseline);
}
