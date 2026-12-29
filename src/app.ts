import { Color, Group, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { GameSound } from './audio/gameSound.ts';
import { type Clock, RealTimeClock } from './clock.ts';
import { apertureOf, type Comfort, type Narrowing, OPEN, stepNarrowing } from './core/comfort.ts';
import { ALL_WELL, stepWatch } from './core/controllerWatch.ts';
import { Game, type GameEvent } from './core/game.ts';
import { hintFor, learnFrom, NOTHING_LEARNT } from './core/lessons.ts';
import type { Level } from './core/level/level.ts';
import { legibility, levelCard } from './core/levelCard.ts';
import {
  add,
  distanceBetween,
  fromYawPitch,
  horizontal,
  length,
  multiply,
  sub,
  type Vec3,
  vec3,
  yawOf,
} from './core/math.ts';
import { type FlatControls, FlatPilot, IDLE_CONTROLS } from './core/pilot/flatPilot.ts';
import { type BodyInput, RESTING_INPUT } from './core/player/bodyInput.ts';
import { eyeRise, type Gait, STANDING, stepGait } from './core/player/gait.ts';
import { headPosition, toWorld } from './core/player/player.ts';
import { type Cue, Senses } from './core/senses.ts';
import { easeFooting, type Footing, LEVEL } from './core/show/footing.ts';
import { shadowStrength } from './core/sky/skyfall.ts';
import { type Veil, veilOver } from './core/veil.ts';
import { Haptics } from './input/haptics.ts';
import { hasControllers, VrInput } from './input/vrInput.ts';
import { createLevelBuilder } from './levels/levelBuilder.ts';
import { LevelsAhead } from './levels/levelsAhead.ts';
import { BodyView } from './render/body/bodyView.ts';
import { ExitView } from './render/door/exitView.ts';
import { EffectsView } from './render/effects/effectsView.ts';
import { WindView } from './render/effects/windView.ts';
import { FIELD_OF_VIEW, FlatCamera } from './render/flatCamera.ts';
import { CardView } from './render/overlay/cardView.ts';
import { ComfortView } from './render/overlay/comfortView.ts';
import { NoticeView } from './render/overlay/noticeView.ts';
import { SignView } from './render/overlay/signView.ts';
import { VeilView } from './render/overlay/veilView.ts';
import { SwarmView } from './render/swarm/swarmView.ts';
import { WorldView } from './render/world/worldView.ts';

const NEAR = 0.03;
const FAR = 700;
const MAX_PIXEL_RATIO = 2;
const FOVEATION = 0.5;

/** Steps are felt more strongly in a headset, so the view moves less there. */
const VR_STEP_SHARE = 0.5;

/** Half the width of the view, one metre away, below which the hands crowd what is between them. */
const NARROW_VIEW = 0.6;

/** What can be seen at ease in a headset: half its width and height, one metre away. */
const HEADSET_VIEW = { halfWidth: 0.72, halfHeight: 0.6 };

/** Metres from the start of a level at which the player has clearly set off. */
const MOVED_OFF = 2.5;

/** Joins the game to the screen, the headset, and whoever is at the controls. */
export class App {
  readonly game: Game;
  readonly renderer: WebGLRenderer;
  readonly sound = new GameSound();
  /** Supplies controls when playing on a flat screen. */
  controls: () => FlatControls = () => IDLE_CONTROLS;
  clock: Clock = new RealTimeClock(() => false);
  /** Called before each simulation step. */
  beforeStep: (dt: number) => void = () => {};
  /** Whether to draw a flat-screen player's hands and level text; off while the menu is up. */
  isFlatPlayerPresent = true;
  /** How much to narrow the view while moving, in a headset. */
  comfort: Comfort = 'off';
  /** Whether something else fills the page, so that there is no need to draw the game. */
  isCovered = false;
  onLevelStarted: (level: Level) => void = () => {};
  /** Called every frame with how far the ink between levels has closed, from 0 to 1. */
  onVeil: (closed: number) => void = () => {};
  /** When the game can be drawn without a pause. */
  readonly ready: Promise<void>;

  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, NEAR, FAR);
  /** Carries the camera and hands: the player's tracking space placed in the world. */
  readonly #rig = new Group();
  readonly #body = new BodyView();
  readonly #effects = new EffectsView();
  readonly #flatCamera = new FlatCamera(this.#camera);
  readonly #wind = new WindView();
  readonly #card = new CardView();
  readonly #notice = new NoticeView('Pick up your controllers.');
  readonly #sign = new SignView();
  readonly #swarm = new SwarmView();
  readonly #comfortView = new ComfortView();
  readonly #veil: VeilView;
  readonly #flatPilot = new FlatPilot();
  readonly #vrInput = new VrInput();
  readonly #levels: LevelsAhead;
  #world: WorldView;
  #exit: ExitView;
  readonly #senses = new Senses();
  readonly #haptics = new Haptics();
  #input: BodyInput = RESTING_INPUT;
  #gait: Gait = STANDING;
  #footing: Footing = LEVEL;
  #narrowing: Narrowing = OPEN;
  #lessons = NOTHING_LEARNT;
  #cardDismissedAt: number | null = null;
  #controllers = ALL_WELL;
  #wasHeldUp = false;
  #entry: Promise<void> | null = null;
  /** How far ink had closed over the view when it was last drawn. */
  #veiled = 0;
  #lastFrameAt = 0;
  /** Drawing once behind the cover, when everything is ready to, saves a pause when it lifts. */
  #isDueRehearsal = false;

  constructor(canvas: HTMLCanvasElement, seed: number, levelNumber: number) {
    this.#levels = new LevelsAhead(seed, levelNumber, createLevelBuilder());
    this.game = new Game(seed, levelNumber, (number) => this.#levels.take(number));
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    // Asking whether a shader compiled means waiting for the answer, the first time each is used.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    this.renderer.xr.setFoveation(FOVEATION);

    this.#veil = new VeilView(this.renderer);
    this.#scene.background = new Color(0xffffff);
    this.#rig.add(this.#camera, this.#body.group);
    this.#scene.add(
      this.#rig,
      this.#effects.group,
      this.#wind.mesh,
      this.#card.mesh,
      this.#notice.mesh,
      this.#sign.mesh,
      this.#swarm.group,
      this.#comfortView.mesh,
      this.#veil.mesh,
    );
    this.#world = this.#viewOf(this.game.level);
    this.#exit = new ExitView(this.game.level.exit, this.game.level.number);
    this.#scene.add(this.#world.mesh, this.#exit.group);
    this.#introduce(this.game.level);

    this.#resize();
    window.addEventListener('resize', () => this.#resize());
    // The window may have changed while the headset had the picture.
    this.renderer.xr.addEventListener('sessionend', () => this.#resize());

    canvas.addEventListener('webglcontextrestored', () => {
      this.#world.sendAgain();
      this.#veil.drawFingers(this.renderer);
    });

    // Shaders take a while to compile, and what first appears mid-game must not hold up a frame.
    this.ready = this.renderer.compileAsync(this.#scene, this.#camera).then(() => {
      this.#isDueRehearsal = true;
    });
  }

  /** The most recent input, from whichever source is driving. */
  get input(): BodyInput {
    return this.#input;
  }

  get isInVr(): boolean {
    return this.renderer.xr.isPresenting;
  }

  /**
   * Whether the headset is showing its own menu, or has been taken off. The controllers do nothing
   * then, so nothing should come falling down on the player either.
   */
  get isInterrupted(): boolean {
    const session = this.renderer.xr.getSession();
    return session !== null && session.visibilityState !== 'visible';
  }

  /**
   * Whether the game should wait for a player in a headset, who cannot do anything about it just now.
   * Ink is left to lift first, as there would be nothing else to see.
   */
  get isHeldUp(): boolean {
    return this.isInterrupted || (this.#controllers.isMissing && this.#veiled === 0);
  }

  /** How far the view has closed in for comfort, from 0 to 1. */
  get narrowed(): number {
    return this.isInVr && this.comfort !== 'off' ? this.#narrowing.closed : 0;
  }

  /** Debug aid: shades unpainted surfaces so the whole world can be seen. */
  set revealed(on: boolean) {
    this.#world.revealed = on;
  }

  start(): void {
    this.renderer.setAnimationLoop((time, frame) => this.#frame(time, frame));
  }

  /** Asking again while the headset is still answering changes nothing. */
  enterVr(): Promise<void> {
    this.#entry ??= this.#openSession().finally(() => {
      this.#entry = null;
    });
    return this.#entry;
  }

  async #openSession(): Promise<void> {
    if (!navigator.xr) throw new Error('This browser does not support WebXR.');
    const session = await navigator.xr.requestSession('immersive-vr', {
      requiredFeatures: ['local-floor'],
    });
    session.addEventListener('visibilitychange', () => {
      if (this.isHeldUp) this.sound.pause();
      else this.sound.resume();
    });
    // A game that opened straight into VR has had no press yet, without which browsers stay silent.
    session.addEventListener('selectstart', () => {
      if (!this.isHeldUp) this.sound.resume();
    });
    session.addEventListener('end', () => this.sound.pause());
    await this.renderer.xr.setSession(session);
  }

  async exitVr(): Promise<void> {
    await this.renderer.xr.getSession()?.end();
  }

  #frame(time: number, frame: XRFrame | undefined): void {
    const elapsed = (time - this.#lastFrameAt) / 1000;
    this.#lastFrameAt = time;
    this.#watchControllers(frame, elapsed);
    const steps = this.clock.steps(elapsed);
    for (const dt of steps) {
      this.beforeStep(dt);
      this.#input = this.#readInput(frame, dt);
      if (this.isInVr) this.game.settleIn(this.#input);
      const { player: before, level } = this.game;
      for (const event of this.game.step(this.#input, dt)) this.#show(event);
      const groundSpeed = this.#groundSpeed(before.origin, dt);
      this.#gait = stepGait(this.#gait, groundSpeed, dt);
      const isElsewhere = this.game.level !== level;
      const { mode, velocity, yaw } = this.game.player;
      const motion = {
        speed: mode === 'grounded' ? groundSpeed : length(velocity),
        isClimbing: mode === 'climbing',
        turned: isElsewhere ? 0 : yaw - before.yaw,
      };
      this.#narrowing = stepNarrowing(isElsewhere ? OPEN : this.#narrowing, motion, dt);
      this.#footing = isElsewhere
        ? LEVEL
        : easeFooting(this.#footing, before, this.game.player, dt);
      for (const cue of this.#senses.step(this.game, this.#input, this.#gait, dt)) {
        this.#makeFelt(cue);
      }
    }
    if (steps.length === 0) this.#input = this.#readInput(frame, 0);
    if (this.isCovered && !this.#isDueRehearsal) return;
    this.#isDueRehearsal = false;
    this.#draw(steps.reduce((sum, dt) => sum + dt, 0));
  }

  #watchControllers(frame: XRFrame | undefined, elapsed: number): void {
    const isMissing = frame !== undefined && !this.isInterrupted && !hasControllers(frame.session);
    this.#controllers = stepWatch(this.#controllers, isMissing, elapsed);
    const { isHeldUp } = this;
    if (this.isInVr && isHeldUp !== this.#wasHeldUp) {
      if (isHeldUp) this.sound.pause();
      else this.sound.resume();
    }
    this.#wasHeldUp = isHeldUp;
  }

  /** How fast the player really moved: walking into a wall is not walking. */
  #groundSpeed(before: Vec3, dt: number): number {
    const { mode, origin, velocity } = this.game.player;
    if (mode !== 'grounded') return 0;
    return Math.min(length(horizontal(velocity)), length(horizontal(sub(origin, before))) / dt);
  }

  #readInput(frame: XRFrame | undefined, dt: number): BodyInput {
    const space = this.renderer.xr.getReferenceSpace();
    if (this.isInVr) return frame && space ? this.#vrInput.read(frame, space) : this.#input;
    const { player, surface, sky } = this.game;
    return this.#flatPilot.pose(this.controls(), player, surface, dt, sky.targets);
  }

  #show(event: GameEvent): void {
    this.#makeFelt(event);
    this.#lessons = learnFrom(this.#lessons, event);
    if (event.type === 'fired') this.#dismissCard();
    const head = headPosition(this.game.player, this.#input);
    this.#body.react(event);
    this.#effects.react(event, head, this.game.player.origin);
    this.#flatCamera.react(event, head, this.game.player.yaw);
    this.#swarm.react(event, this.game.swarm, this.game.levelTime, head);
    if (event.type === 'levelStarted') {
      this.#replaceLevel(event.level);
      this.onLevelStarted(event.level);
    }
  }

  /** For the ears and hands. */
  #makeFelt(event: GameEvent | Cue): void {
    this.sound.hear(event);
    const session = this.renderer.xr.getSession();
    if (session) this.#haptics.feel(event, session, headPosition(this.game.player, this.#input));
  }

  #replaceLevel(level: Level): void {
    this.#scene.remove(this.#world.mesh, this.#exit.group);
    this.#world.dispose();
    this.#exit.dispose();
    this.#world = this.#viewOf(level);
    this.#exit = new ExitView(level.exit, level.number);
    this.#scene.add(this.#world.mesh, this.#exit.group);
    this.#introduce(level);
  }

  #viewOf(level: Level): WorldView {
    return new WorldView(this.#levels.meshOf(level), this.game.paint);
  }

  #introduce({ number, spawn, exit }: Level): void {
    const { journey } = this.game;
    this.#cardDismissedAt = null;
    this.#card.write(
      levelCard(number, distanceBetween(spawn, exit), journey, hintFor(this.#lessons)),
    );
    this.#sign.placeBeside(spawn);
  }

  /** `elapsed` is how much game time has passed since the last frame. */
  #draw(elapsed: number): void {
    const { player, gunHand, hue, balls, surface } = this.game;
    const { sky, swarm, levelTime, time } = this.game;
    const rise = this.#footing + eyeRise(this.#gait) * (this.isInVr ? VR_STEP_SHARE : 1);
    this.#rig.position.set(player.origin.x, player.origin.y + rise, player.origin.z);
    this.#rig.rotation.y = player.yaw;
    if (!this.isInVr) this.#flatCamera.update(this.#input.head, player, elapsed);
    this.#sign.mesh.visible = this.isInVr && this.game.level.number === 1;
    this.#body.group.visible = this.isInVr || this.isFlatPlayerPresent;
    const head = headPosition(player, this.#input);
    /** Where the player sees from, which steps along more smoothly than they do. */
    const eyes = add(head, vec3(0, rise, 0));
    const threat = sky.warningTo(head, player);
    const alarm = this.#swarm.alarmAt(swarm.warningTo(head, player), elapsed);
    const danger = Math.max(alarm, threat ? shadowStrength(threat.height, 1) : 0);
    const { isInVr } = this;
    const { halfWidth } = this.#flatCamera;
    this.#body.update(
      {
        input: this.#input,
        player,
        surface,
        gait: this.#gait,
        gunHand,
        hue,
        danger,
        isInVr,
        isAway: this.isInterrupted || this.#controllers.isMissing,
        halfWidth,
        rise,
        time,
      },
      elapsed,
    );
    const { muzzle } = this.#body;
    const source = toWorld(player, this.#input.hands[gunHand].position);
    this.#effects.update({ balls, source, muzzle, carried: player.velocity }, elapsed);
    this.#wind.update(eyes, player.velocity, player.mode === 'climbing', elapsed);
    const veil = this.#veilNow(eyes);
    const { spawn } = this.game.level;
    if (length(horizontal(sub(head, spawn))) > MOVED_OFF) this.#dismissCard();
    const heading = player.yaw + yawOf(this.#input.head.orientation);
    const facing = multiply(fromYawPitch(player.yaw, 0), this.#input.head.orientation);
    const inView = isInVr ? HEADSET_VIEW : this.#flatCamera.inView;
    this.#swarm.update(swarm, levelTime, { eyes, facing, ...inView }, elapsed);
    // Only one thing is said at a time.
    const { notice } = this.#controllers;
    this.#notice.update(notice * legibility(veil.closed), eyes, heading);
    this.#card.update(
      { levelTime, dismissedAt: this.#cardDismissedAt, veiled: Math.max(veil.closed, notice) },
      eyes,
      heading,
      !isInVr && halfWidth < NARROW_VIEW,
    );
    this.#card.mesh.visible &&= this.isInVr || this.isFlatPlayerPresent;
    const { closed } = this.#narrowing;
    const comfort = isInVr ? this.comfort : 'off';
    this.#comfortView.update(apertureOf(comfort, { closed, danger, veiled: veil.closed }), danger);
    this.#veil.update(veil, eyes);
    this.#veiled = veil.closed;
    this.onVeil(veil.closed);
    this.#exit.update(this.game.time, head);
    this.#world.update(sky, levelTime, threat?.drop ?? null);
    this.sound.update(this.game, head, facing, this.#senses.airspeed);
    this.renderer.render(this.#scene, this.#camera);
  }

  /** The player has set to work, and the words are in the way. */
  #dismissCard(): void {
    this.#cardDismissedAt ??= this.game.levelTime;
  }

  #veilNow(head: Vec3): Veil {
    const { journey, levelTime, doom, level, rescueTime, player, surface } = this.game;
    const squeeze = player.isStooping ? surface.distance(head) : null;
    const { exit } = level;
    return veilOver({ journey, levelTime, falling: doom, exit, head, rescueTime, squeeze });
  }

  #resize(): void {
    if (this.isInVr) return;
    const { innerWidth, innerHeight } = window;
    this.#camera.aspect = innerWidth / innerHeight;
    this.#camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
  }
}
