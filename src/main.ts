import { App } from './app.ts';
import { RealTimeClock } from './clock.ts';
import { type Comfort, parseComfort } from './core/comfort.ts';
import { VR_CONTROLS } from './core/vrControls.ts';
import type { FlatSource } from './input/flatSource.ts';
import { KeyboardMouse } from './input/keyboardMouse.ts';
import { TouchScreen } from './input/touchScreen.ts';
import { splatAtlasReady } from './render/splatAtlas.ts';
import { crossThreshold } from './title/threshold.ts';
import { TitlePage } from './title/titlePage.ts';

const MAX_SEED = 99999;
/** How far the ink closes before whatever is written over the picture goes too. */
const HIDES_DISPLAY = 0.4;
/** Browsers refuse the mouse for a second or so after Esc is pressed. */
const NO_POINTER = 'The browser is still holding on to the mouse. Give it a second, and try again.';

type AgentMode = 'flat' | 'vr';

interface Options {
  readonly seed: number;
  readonly level: number;
  readonly agent: AgentMode | null;
  readonly comfort: Comfort;
}

function readOptions(): Options {
  const params = new URLSearchParams(location.search);
  const wholeNumber = (name: string): number | null => {
    const value = Number.parseInt(params.get(name) ?? '', 10);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  };
  const agent = params.get('agent');
  return {
    seed: wholeNumber('seed') ?? Math.floor(Math.random() * MAX_SEED),
    level: Math.max(1, wholeNumber('level') ?? 1),
    agent: agent === 'flat' || agent === 'vr' ? agent : null,
    comfort: parseComfort(params.get('comfort')),
  };
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

/**
 * What is on the page over the game, which the stylesheet arranges. While the player is `immersed` in a
 * headset there is no menu on it, as the page can be glimpsed on the way in.
 */
type ScreenName = 'title' | 'entering' | 'playing' | 'paused' | 'immersed';

function setScreen(name: ScreenName): void {
  document.body.dataset.state = name;
}

/** Keeps what is written over the picture in step with the game. */
function trackLevel(app: App): void {
  const show = (): void => {
    for (const place of document.querySelectorAll('[data-level]')) {
      place.textContent = `${app.game.level.number}`;
    }
  };
  app.onLevelStarted = show;
  show();
  app.onVeil = (closed) => document.body.toggleAttribute('data-veiled', closed > HIDES_DISPLAY);
}

async function startForAgent(options: Options, canvas: HTMLCanvasElement): Promise<void> {
  const { PilotApi } = await import('./agent/pilotApi.ts');
  // The emulator has to replace navigator.xr before the renderer looks at it.
  const headset =
    options.agent === 'vr'
      ? new (await import('./agent/emulatedHeadset.ts')).EmulatedHeadset()
      : null;
  const app = new App(canvas, options.seed, options.level);
  // Agents can fire the moment they have the controls, and expect to see the same thing every time.
  await splatAtlasReady;
  app.comfort = options.comfort;
  trackLevel(app);
  setScreen('playing');
  app.start();
  window.pilot = new PilotApi(app, headset);
}

function createFlatSource(canvas: HTMLCanvasElement): FlatSource {
  const isTouchDevice = matchMedia('(hover: none) and (pointer: coarse)').matches;
  document.body.dataset.controls = isTouchDevice ? 'touch' : 'keyboard';
  document.body.dataset.help = document.body.dataset.controls;
  return isTouchDevice
    ? new TouchScreen(element('touch'), element('pause'), element('thumbstick'))
    : new KeyboardMouse(canvas);
}

const isHeadset = /OculusBrowser|\bVR\b/.test(navigator.userAgent);

/** In a headset's browser, the controls worth reading about are the ones in the player's hands. */
function listVrControls(): void {
  const rows = VR_CONTROLS.map(([action, control]) => {
    const row = document.createElement('div');
    const [term, detail] = [document.createElement('dt'), document.createElement('dd')];
    term.textContent = action;
    detail.textContent = control;
    row.append(term, detail);
    return row;
  });
  document.querySelector('.for-headset')?.replaceChildren(...rows);
  document.body.dataset.help = 'headset';
}

function startForPerson(options: Options, canvas: HTMLCanvasElement): void {
  const app = new App(canvas, options.seed, options.level);
  const player = createFlatSource(canvas);
  app.controls = player.read;
  // The first level waits until the player is through the title's door.
  const isWaiting = (): boolean =>
    !player.isActive || document.body.dataset.state === ('entering' satisfies ScreenName);
  app.clock = new RealTimeClock(() => (app.isInVr ? app.isInterrupted : isWaiting()));

  const title = new TitlePage(element('title-paint'), element('title'), element('menu'));
  let hasStarted = false;
  const showState = (): void => {
    const isEntering = player.isActive && document.body.dataset.state === 'title';
    hasStarted ||= player.isActive || app.isInVr;
    if (app.isInVr) setScreen('immersed');
    else if (isEntering) setScreen('entering');
    else setScreen(player.isActive ? 'playing' : hasStarted ? 'paused' : 'title');
    if (isEntering)
      void crossThreshold(element<HTMLCanvasElement>('threshold'), title.door, showState);
    if (player.isActive || app.isInVr) element('problem').textContent = '';
    // The keyboard can go straight back in.
    else if (hasStarted) element('play').focus();

    if (hasStarted) title.stop();
    else title.start();
    app.isFlatPlayerPresent = player.isActive;
    app.isCovered = !hasStarted;
    if (player.isActive) app.sound.play();
    else if (!app.isInVr) app.sound.pause();
  };
  const showProblem = (problem: unknown): void => {
    element('problem').textContent = problem instanceof Error ? problem.message : String(problem);
  };
  trackLevel(app);
  showState();
  player.onActiveChange = showState;
  element('play').addEventListener('click', () => {
    app.sound.play();
    player.activate().catch(() => {
      app.sound.pause();
      showProblem(NO_POINTER);
    });
  });
  for (const change of ['sessionstart', 'sessionend'] as const) {
    app.renderer.xr.addEventListener(change, showState);
  }

  const vrButton = element<HTMLButtonElement>('enter-vr');
  vrButton.addEventListener('click', () => {
    app.sound.play();
    app.enterVr().catch((problem) => {
      app.sound.pause();
      showProblem(problem);
    });
  });
  void navigator.xr?.isSessionSupported('immersive-vr').then((isSupported) => {
    vrButton.hidden = !isSupported;
    if (isSupported && isHeadset) listVrControls();
  });
  // Browsers hide WebXR from insecure pages, so there is no other sign of what is wrong.
  if (isHeadset && !window.isSecureContext) {
    showProblem(
      'VR only works on a secure page, and this address starts with http://. On the computer, run “npm run dev:quest” and open the https:// address it prints.',
    );
  }
  app.start();
}

const options = readOptions();
const canvas = element<HTMLCanvasElement>('view');
if (options.agent) await startForAgent(options, canvas);
else startForPerson(options, canvas);
