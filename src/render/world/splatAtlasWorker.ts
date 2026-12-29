import { bakeSplatShapes } from '../../core/paint/splatRelief.ts';

const shapes = bakeSplatShapes();
postMessage(shapes, { transfer: [shapes.buffer] });
