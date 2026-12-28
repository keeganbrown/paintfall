type Box = Readonly<{ type: string; at: number; body: number }>;

/** Boxes of an MP4 that only hold others. */
const HOLDERS = new Set(['moov', 'trak', 'mdia', 'moof', 'traf']);
/** What the browser's recorder writes for each frame: how long, and how big. */
const RECORDED_FLAGS = 0x000305;
const BOX_HEADER = 8;

/**
 * Recordings carry the time each frame took to make. This gives every frame of an MP4 straight from
 * Chromium's recorder the same time instead, so that all of them last `seconds`. Changes it in place.
 */
export function steadyFrames(movie: Buffer, seconds: number): void {
  const boxes = listBoxes(movie, 0, movie.length);
  const runs = boxes.filter(({ type }) => type === 'trun');
  if (runs.some(({ body }) => movie.readUInt32BE(body) % 0x1000000 !== RECORDED_FLAGS)) {
    throw new Error('The recorder writes its frames differently now.');
  }
  const framesIn = ({ body }: Box): number => movie.readUInt32BE(body + 4);
  const frames = runs.reduce((sum, run) => sum + framesIn(run), 0);
  const media = boxes.find(({ type }) => type === 'mdhd');
  if (!media || frames === 0) throw new Error('Nothing was recorded.');
  // Its version has 64-bit dates before the time scale.
  const frameLength = Math.round((movie.readUInt32BE(media.body + 20) * seconds) / frames);

  let framesSoFar = 0;
  for (const box of boxes) {
    if (box.type === 'tfdt')
      movie.writeBigUInt64BE(BigInt(framesSoFar * frameLength), box.body + 4);
    if (box.type === 'trun') {
      for (let i = 0; i < framesIn(box); i++)
        movie.writeUInt32BE(frameLength, box.body + 16 + i * 8);
      framesSoFar += framesIn(box);
    }
    // An index by the old times, which players can do without.
    if (box.type === 'mfra') movie.write('free', box.at + 4, 'latin1');
  }
}

function listBoxes(movie: Buffer, start: number, end: number): Box[] {
  const boxes: Box[] = [];
  for (let at = start; at < end; ) {
    const size = movie.readUInt32BE(at);
    const type = movie.toString('latin1', at + 4, at + BOX_HEADER);
    if (size < BOX_HEADER) throw new Error(`Cannot read the box ${type}.`);
    const body = at + BOX_HEADER;
    boxes.push({ type, at, body });
    if (HOLDERS.has(type)) boxes.push(...listBoxes(movie, body, at + size));
    at += size;
  }
  return boxes;
}
