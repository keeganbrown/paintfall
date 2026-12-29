import { Group } from 'three';
import type { GameEvent } from '../../core/game.ts';
import { add, rotateY, smoothstep, type Vec3, vec3, yawOf, ZERO } from '../../core/math.ts';
import type { Onlooker } from '../../core/show/edgeHint.ts';
import { weave } from '../../core/show/weave.ts';
import { ease } from '../../core/spring.ts';
import type { Peril, Swarm } from '../../core/swarm/swarm.ts';
import { font, INK_ON_PAGE, TextPanel, writeLine } from '../overlay/textPanel.ts';
import { BurstsView } from './burstsView.ts';
import { EdgeHintView } from './edgeHintView.ts';
import { FlockView } from './flockView.ts';
import { HuntersView, type Seen } from './huntersView.ts';
import { TrailsView } from './trailsView.ts';

const WORDS = 'Time is up. Get to the door.';
/** In millimetres. */
const SIZE = { width: 1400, height: 140 };
const TYPE = { size: 100, baseline: 104 };
/** In metres from the eyes, below the crosshair and the horizon. */
const PLACE = vec3(0, -0.5, -2.6);
const TILT = Math.atan2(-PLACE.y, -PLACE.z);
/** Drawn over everything, so that nothing can cut the words in half. */
const RENDER_ORDER = 20;
/** Seconds after the swarm begins. */
const SHOWN = { from: 0.5, to: 5.5 };
const FADE = 0.7;
/** Per second: how quickly hands redden, and recover. They must not flicker when many come at once. */
const ALARM = { rises: 12, falls: 3 };

/** All that is seen of the swarm. It is there from the start, so that nothing has to be made ready. */
export class SwarmView {
  readonly group = new Group();
  readonly #flock = new FlockView();
  readonly #hunters = new HuntersView();
  readonly #trails = new TrailsView();
  readonly #bursts = new BurstsView();
  readonly #edgeHint = new EdgeHintView();
  readonly #seen: Seen[] = [];
  readonly #spare: Seen[] = [];
  #alarm = 0;
  readonly #notice = new TextPanel(SIZE.width, SIZE.height);

  constructor() {
    const { mesh } = this.#notice;
    mesh.material.depthTest = false;
    mesh.renderOrder = RENDER_ORDER;
    this.#notice.draw((context) => {
      context.textAlign = 'center';
      context.font = font(600, TYPE.size);
      writeLine(context, WORDS, SIZE.width / 2, TYPE.baseline, INK_ON_PAGE);
    });
    this.group.add(
      ...[this.#hunters.mesh, this.#trails.mesh, this.#bursts.mesh, this.#flock.mesh],
      ...[this.#edgeHint.mesh, mesh],
    );
  }

  react(event: GameEvent, swarm: Swarm, levelTime: number, head: Vec3): void {
    if (event.type === 'hunterLeft') {
      this.#flock.lose(event.hunter, swarm.age);
    } else if (event.type === 'hunterBurst') {
      this.#bursts.add(event.burst, levelTime, head);
    } else if (event.type === 'levelStarted') {
      this.#flock.clear();
      this.#trails.clear();
      this.#bursts.clear();
      this.#alarm = 0;
    }
  }

  /** How red the player's hands should be, from 0 to 1. */
  alarmAt(peril: Peril | null, dt: number): number {
    const { rises, falls } = ALARM;
    this.#alarm = ease(this.#alarm, peril ? 1 : 0, peril ? rises : falls, dt);
    return this.#alarm;
  }

  /** `dt` is how much game time has passed since the last frame. */
  update(swarm: Swarm, levelTime: number, onlooker: Onlooker, dt: number): void {
    this.group.visible = swarm.isLoose;
    if (!swarm.isLoose) return;
    const { eyes, facing } = onlooker;
    this.#flock.update(swarm);
    this.#see(swarm, levelTime, eyes);
    this.#hunters.update(this.#seen);
    this.#trails.update(this.#seen, levelTime);
    this.#bursts.update(levelTime);
    this.#edgeHint.update(swarm.hunters, onlooker, dt);
    this.#showNotice(swarm.age, eyes, yawOf(facing));
  }

  /** Works out where to draw each hunter, without making anything new unless there are more than ever. */
  #see({ hunters }: Swarm, levelTime: number, eyes: Vec3): void {
    this.#seen.length = 0;
    hunters.forEach((hunter, i) => {
      this.#spare[i] ??= { number: 0, at: { x: 0, y: 0, z: 0 }, velocity: ZERO, redness: 0 };
      const seen = this.#spare[i] as Seen;
      seen.number = hunter.number;
      seen.velocity = hunter.velocity;
      seen.redness = hunter.rednessAt(levelTime);
      weave(hunter, seen.redness, eyes, levelTime, seen.at);
      this.#seen.push(seen);
    });
  }

  #showNotice(seconds: number, eyes: Vec3, heading: number): void {
    const { from, to } = SHOWN;
    const opacity =
      smoothstep(from, from + FADE, seconds) * (1 - smoothstep(to, to + FADE, seconds));
    const { mesh } = this.#notice;
    // Appears where the player is looking, but does not swing around with their head after that.
    if (!mesh.visible) mesh.rotation.set(-TILT, heading, 0, 'YXZ');
    mesh.visible = opacity > 0;
    mesh.material.opacity = opacity;
    const { x, y, z } = add(eyes, rotateY(PLACE, mesh.rotation.y));
    mesh.position.set(x, y, z);
  }
}
