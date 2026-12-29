import { Color, Group, PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import { apertureOf, type Comfort } from '../core/comfort.ts';
import type { Game, GameEvent } from '../core/game.ts';
import { hintFor, learnFrom, NOTHING_LEARNT } from '../core/lessons.ts';
import type { Level } from '../core/level/level.ts';
import { legibility, levelCard } from '../core/levelCard.ts';
import {
  add,
  distanceBetween,
  horizontal,
  length,
  sub,
  type Vec3,
  vec3,
  yawOf,
} from '../core/math.ts';
import type { BodyInput } from '../core/player/bodyInput.ts';
import { eyeRise } from '../core/player/gait.ts';
import { facingOf, headPosition, toWorld } from '../core/player/player.ts';
import type { Ride } from '../core/ride.ts';
import { shadowStrength } from '../core/sky/drop.ts';
import { type Veil, veilOver } from '../core/veil.ts';
import { BodyView } from './body/bodyView.ts';
import { ExitView } from './door/exitView.ts';
import { EffectsView } from './effects/effectsView.ts';
import { WindView } from './effects/windView.ts';
import { FIELD_OF_VIEW, FlatCamera } from './flatCamera.ts';
import { CardView } from './overlay/cardView.ts';
import { ComfortView } from './overlay/comfortView.ts';
import { NoticeView } from './overlay/noticeView.ts';
import { SignView } from './overlay/signView.ts';
import { VeilView } from './overlay/veilView.ts';
import { SwarmView } from './swarm/swarmView.ts';
import type { LevelMesh } from './world/levelMesh.ts';
import { WorldView } from './world/worldView.ts';

const NEAR = 0.03;
const FAR = 700;

/** Steps are felt more strongly in a headset, so the view moves less there. */
const VR_STEP_SHARE = 0.5;

/** Half the width of the view, one metre away, below which the hands crowd what is between them. */
const NARROW_VIEW = 0.6;

/** What can be seen at ease in a headset: half its width and height, one metre away. */
const HEADSET_VIEW = { halfWidth: 0.72, halfHeight: 0.6 };

/** Metres from the start of a level at which the player has clearly set off. */
const MOVED_OFF = 2.5;

/** Whoever is looking, what they are doing, and how they want to see it. */
export type Viewer = Readonly<{
  input: BodyInput;
  ride: Ride;
  isInVr: boolean;
  /** Whether to draw a flat-screen player's hands and level text. */
  isPresent: boolean;
  /** Whether a player in a headset is away from the game, so that their hands are not theirs. */
  isAway: boolean;
  /** How strongly to ask for the controllers, from 0 to 1. */
  notice: number;
  comfort: Comfort;
}>;

/** Everything there is to see: arranged here, and each drawn by a view of its own. */
export class GameView {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, NEAR, FAR);
  readonly #renderer: WebGLRenderer;
  readonly #game: Game;
  readonly #meshOf: (level: Level) => LevelMesh;
  /** Carries the camera and hands: the player's tracking space placed in the world. */
  readonly #rig = new Group();
  readonly #body = new BodyView();
  readonly #effects = new EffectsView();
  readonly #flatCamera = new FlatCamera(this.camera);
  readonly #wind = new WindView();
  readonly #card = new CardView();
  readonly #notice = new NoticeView('Pick up your controllers.');
  readonly #sign = new SignView();
  readonly #swarm = new SwarmView();
  readonly #comfort = new ComfortView();
  readonly #veil: VeilView;
  #world: WorldView;
  #exit: ExitView;
  #lessons = NOTHING_LEARNT;
  #cardDismissedAt: number | null = null;

  constructor(renderer: WebGLRenderer, game: Game, meshOf: (level: Level) => LevelMesh) {
    this.#renderer = renderer;
    this.#game = game;
    this.#meshOf = meshOf;
    this.#veil = new VeilView(renderer);
    this.scene.background = new Color(0xffffff);
    this.#rig.add(this.camera, this.#body.group);
    this.scene.add(
      this.#rig,
      this.#effects.group,
      this.#wind.mesh,
      this.#card.mesh,
      this.#notice.mesh,
      this.#sign.mesh,
      this.#swarm.group,
      this.#comfort.mesh,
      this.#veil.mesh,
    );
    [this.#world, this.#exit] = this.#enter(game.level);
  }

  /** Debug aid: shades unpainted surfaces so the whole world can be seen. */
  set revealed(on: boolean) {
    this.#world.revealed = on;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.#renderer.setSize(width, height);
  }

  /** Sends whatever was only ever on the graphics card there again, after it has forgotten it. */
  restore(): void {
    this.#world.sendAgain();
    this.#veil.drawFingers(this.#renderer);
  }

  react(event: GameEvent, input: BodyInput): void {
    const { player, swarm, levelTime } = this.#game;
    this.#lessons = learnFrom(this.#lessons, event);
    if (event.type === 'fired') this.#dismissCard();
    const head = headPosition(player, input);
    this.#body.react(event);
    this.#effects.react(event, head, player.origin);
    this.#flatCamera.react(event, head, player.yaw);
    this.#swarm.react(event, swarm, levelTime, head);
    if (event.type === 'levelStarted') this.#replaceLevel(event.level);
  }

  /** Draws the game as it is now, `elapsed` seconds of it after the last time. */
  draw(viewer: Viewer, elapsed: number): Veil {
    const { input, ride, isInVr } = viewer;
    const { player, sky, swarm, level, levelTime, time } = this.#game;
    const rise = ride.footing + eyeRise(ride.gait) * (isInVr ? VR_STEP_SHARE : 1);
    this.#rig.position.set(player.origin.x, player.origin.y + rise, player.origin.z);
    this.#rig.rotation.y = player.yaw;
    if (!isInVr) this.#flatCamera.update(input.head, player, elapsed);
    const head = headPosition(player, input);
    /** Where the player sees from, which steps along more smoothly than they do. */
    const eyes = add(head, vec3(0, rise, 0));

    const threat = sky.warningTo(head, player);
    const alarm = this.#swarm.alarmAt(swarm.warningTo(head, player), elapsed);
    const danger = Math.max(alarm, threat ? shadowStrength(threat.height, 1) : 0);
    this.#drawBody(viewer, { danger, rise }, elapsed);
    this.#wind.update(eyes, player.velocity, player.mode === 'climbing', elapsed);
    const inView = isInVr ? HEADSET_VIEW : this.#flatCamera.inView;
    const facing = facingOf(player, input);
    this.#swarm.update(swarm, levelTime, { eyes, facing, ...inView }, elapsed);

    const veil = this.#veilNow(eyes);
    if (length(horizontal(sub(head, level.spawn))) > MOVED_OFF) this.#dismissCard();
    this.#sign.mesh.visible = isInVr && level.number === 1;
    this.#drawWords(viewer, veil, eyes);
    const comfort = isInVr ? viewer.comfort : 'off';
    const { closed } = ride.narrowing;
    this.#comfort.update(apertureOf(comfort, { closed, danger, veiled: veil.closed }), danger);
    this.#veil.update(veil, eyes);
    this.#exit.update(time, head);
    this.#world.update(sky, levelTime, threat?.drop ?? null);
    this.#renderer.render(this.scene, this.camera);
    return veil;
  }

  #drawBody(
    { input, ride, isInVr, isPresent, isAway }: Viewer,
    { danger, rise }: Readonly<{ danger: number; rise: number }>,
    elapsed: number,
  ): void {
    const { player, surface, gunHand, hue, balls, time } = this.#game;
    const { halfWidth } = this.#flatCamera;
    this.#body.group.visible = isInVr || isPresent;
    this.#body.update(
      {
        input,
        player,
        surface,
        gait: ride.gait,
        gunHand,
        hue,
        danger,
        isInVr,
        isAway,
        halfWidth,
        rise,
        time,
      },
      elapsed,
    );
    const { muzzle } = this.#body;
    const source = toWorld(player, input.hands[gunHand].position);
    this.#effects.update({ balls, source, muzzle, carried: player.velocity }, elapsed);
  }

  /** Only one thing is said at a time. */
  #drawWords({ input, isInVr, isPresent, notice }: Viewer, { closed }: Veil, eyes: Vec3): void {
    const { player, levelTime } = this.#game;
    const heading = player.yaw + yawOf(input.head.orientation);
    this.#notice.update(notice * legibility(closed), eyes, heading);
    this.#card.update(
      { levelTime, dismissedAt: this.#cardDismissedAt, veiled: Math.max(closed, notice) },
      eyes,
      heading,
      !isInVr && this.#flatCamera.halfWidth < NARROW_VIEW,
    );
    this.#card.mesh.visible &&= isInVr || isPresent;
  }

  #replaceLevel(level: Level): void {
    this.scene.remove(this.#world.mesh, this.#exit.group);
    this.#world.dispose();
    this.#exit.dispose();
    [this.#world, this.#exit] = this.#enter(level);
  }

  #enter(level: Level): [WorldView, ExitView] {
    const { number, spawn, exit } = level;
    const world = new WorldView(this.#meshOf(level), this.#game.paint);
    const door = new ExitView(exit, number);
    this.scene.add(world.mesh, door.group);
    const { journey } = this.#game;
    this.#cardDismissedAt = null;
    this.#card.write(
      levelCard(number, distanceBetween(spawn, exit), journey, hintFor(this.#lessons)),
    );
    this.#sign.placeBeside(spawn);
    return [world, door];
  }

  /** The player has set to work, and the words are in the way. */
  #dismissCard(): void {
    this.#cardDismissedAt ??= this.#game.levelTime;
  }

  #veilNow(head: Vec3): Veil {
    const { journey, levelTime, doom, level, rescueTime, player, surface } = this.#game;
    const squeeze = player.isStooping ? surface.distance(head) : null;
    const { exit } = level;
    return veilOver({ journey, levelTime, falling: doom, exit, head, rescueTime, squeeze });
  }
}
