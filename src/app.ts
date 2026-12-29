import { WebGLRenderer } from 'three';
import { GameSound } from './audio/gameSound.ts';
import { type Clock, RealTimeClock } from './clock.ts';
import type { Comfort } from './core/comfort.ts';
import { ALL_WELL, stepWatch } from './core/controllerWatch.ts';
import { Game, type GameEvent } from './core/game.ts';
import type { Level } from './core/level/level.ts';
import { type FlatControls, FlatPilot, IDLE_CONTROLS } from './core/pilot/flatPilot.ts';
import { type BodyInput, RESTING_INPUT } from './core/player/bodyInput.ts';
import { facingOf, headPosition } from './core/player/player.ts';
import { Ride } from './core/ride.ts';
import type { Cue } from './core/senses.ts';
import { Haptics } from './input/haptics.ts';
import { hasControllers, VrInput } from './input/vrInput.ts';
import { createLevelBuilder } from './levels/levelBuilder.ts';
import { LevelsAhead } from './levels/levelsAhead.ts';
import { GameView } from './render/gameView.ts';

const MAX_PIXEL_RATIO = 2;
const FOVEATION = 0.5;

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

  readonly #view: GameView;
  readonly #flatPilot = new FlatPilot();
  readonly #vrInput = new VrInput();
  readonly #levels: LevelsAhead;
  readonly #ride = new Ride();
  readonly #haptics = new Haptics();
  #input: BodyInput = RESTING_INPUT;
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
    this.renderer = createRenderer(canvas);
    this.#view = new GameView(this.renderer, this.game, (level) => this.#levels.meshOf(level));

    this.#resize();
    window.addEventListener('resize', () => this.#resize());
    // The window may have changed while the headset had the picture.
    this.renderer.xr.addEventListener('sessionend', () => this.#resize());

    canvas.addEventListener('webglcontextrestored', () => this.#view.restore());

    // Shaders take a while to compile, and what first appears mid-game must not hold up a frame.
    this.ready = this.renderer.compileAsync(this.#view.scene, this.#view.camera).then(() => {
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
    return this.isInVr && this.comfort !== 'off' ? this.#ride.narrowing.closed : 0;
  }

  /** Debug aid: shades unpainted surfaces so the whole world can be seen. */
  set revealed(on: boolean) {
    this.#view.revealed = on;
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
      const { player, level } = this.game;
      for (const event of this.game.step(this.#input, dt)) this.#show(event);
      const cues = this.#ride.step({ player, level }, this.game, this.#input, dt);
      for (const cue of cues) this.#makeFelt(cue);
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

  #readInput(frame: XRFrame | undefined, dt: number): BodyInput {
    const space = this.renderer.xr.getReferenceSpace();
    if (this.isInVr) return frame && space ? this.#vrInput.read(frame, space) : this.#input;
    const { player, surface, sky } = this.game;
    return this.#flatPilot.pose(this.controls(), player, surface, dt, sky.targets);
  }

  #show(event: GameEvent): void {
    this.#makeFelt(event);
    this.#view.react(event, this.#input);
    if (event.type === 'levelStarted') this.onLevelStarted(event.level);
  }

  /** For the ears and hands. */
  #makeFelt(event: GameEvent | Cue): void {
    this.sound.hear(event);
    const session = this.renderer.xr.getSession();
    if (session) this.#haptics.feel(event, session, headPosition(this.game.player, this.#input));
  }

  /** `elapsed` is how much game time has passed since the last frame. */
  #draw(elapsed: number): void {
    const { game } = this;
    const input = this.#input;
    const { isMissing, notice } = this.#controllers;
    const { closed } = this.#view.draw(
      {
        input,
        ride: this.#ride,
        isInVr: this.isInVr,
        isPresent: this.isFlatPlayerPresent,
        isAway: this.isInterrupted || isMissing,
        notice,
        comfort: this.comfort,
      },
      elapsed,
    );
    this.#veiled = closed;
    this.onVeil(closed);
    const facing = facingOf(game.player, input);
    this.sound.update(game, headPosition(game.player, input), facing, this.#ride.airspeed);
  }

  #resize(): void {
    if (this.isInVr) return;
    this.#view.resize(window.innerWidth, window.innerHeight);
  }
}

function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  // Asking whether a shader compiled means waiting for the answer, the first time each is used.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFoveation(FOVEATION);
  return renderer;
}
