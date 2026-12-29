import { buffersOf, buildModels } from './packedModels.ts';

const models = buildModels();
postMessage(models, { transfer: buffersOf(models) });
