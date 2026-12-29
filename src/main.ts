import { App } from './app.ts';
import { RealTimeClock } from './clock.ts';
import { type Comfort, parseComfort } from './core/comfort.ts';
import { VR_CONTROLS } from './core/vrControls.ts';
import type { FlatSource } from './input/flatSource.ts';
import { KeyboardMouse } from './input/keyboardMouse.ts';
import { TouchScreen } from './input/touchScreen.ts';
import { bodyModelsReady } from './render/body/bodyModels.ts';
import { splatAtlasReady } from './render/world/splatAtlas.ts';
import { offerComfort } from './title/comfortSetting.ts';
import { isStoreApp } from './title/storeApp.ts';
import { crossThreshold } from './title/threshold.ts';
import { TitlePage } from './title/titlePage.ts';
import { EITHER, findWaysIn, VR_ONLY, type WaysIn } from './title/waysIn.ts';

const MAX_SEED = 99999;
/** How far the ink closes before whatever is written over the picture goes too. */
const HIDES_DISPLAY = 0.4;
/** Browsers refuse the mouse for a second or so after Esc is pressed. */
const NO_POINTER = 'The browser is still holding on to the mouse. Give it a second, and try again.';

const NO_VR = 'VR did not start. You can try again, or play here.';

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
  await Promise.all([splatAtlasReady, bodyModelsReady]);
  app.comfort = options.comfort;
  trackLevel(app);
  setScreen('playing');
  app.start();
  window.pilot = new PilotApi(app, headset);
}

function createFlatSource(canvas: HTMLCanvasElement): FlatSource {
  const isTouchDevice = matchMedia('(hover: none) and (pointer: coarse)').matches;
  document.body.dataset.controls = isTouchDevice ? 'touch' : 'keyboard';
  return isTouchDevice
    ? new TouchScreen(element('touch'), element('pause'), element('thumbstick'))
    : new KeyboardMouse(canvas);
}

const isHeadset = /OculusBrowser|\bVR\b/.test(navigator.userAgent);

/** The same words as on the sign in the game. */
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
}

function startForPerson(options: Options, canvas: HTMLCanvasElement): void {
  const app = new App(canvas, options.seed, options.level);
  const player = createFlatSource(canvas);
  app.controls = player.read;
  // The first level waits until the player is through the title's door.
  const isWaiting = (): boolean =>
    !player.isActive || document.body.dataset.state === ('entering' satisfies ScreenName);
  app.clock = new RealTimeClock(() => (app.isInVr ? app.isHeldUp : isWaiting()));

  const title = new TitlePage(element('title-paint'), element('title'), element('menu'));
  let hasStarted = false;
  const playButton = element<HTMLButtonElement>('play');
  const vrButton = element<HTMLButtonElement>('enter-vr');
  const offer = ({ vr, here }: WaysIn): void => {
    vrButton.hidden = !vr;
    element('comfort').hidden = !vr;
    playButton.hidden = !here;
    element('best-in-vr').hidden = vr;
    // The controls worth reading about are those of the way in that is offered.
    const isForHeadset = vr && (isHeadset || !here);
    document.body.dataset.help = isForHeadset ? 'headset' : document.body.dataset.controls;
  };
  const showState = (): void => {
    const isEntering = player.isActive && document.body.dataset.state === 'title';
    hasStarted ||= player.isActive || app.isInVr;
    if (app.isInVr) setScreen('immersed');
    else if (isEntering) setScreen('entering');
    else setScreen(player.isActive ? 'playing' : hasStarted ? 'paused' : 'title');
    if (isEntering)
      void crossThreshold(element<HTMLCanvasElement>('threshold'), title.door, showState);
    if (app.isInVr) {
      vrButton.textContent = 'Return to VR';
      offer(VR_ONLY);
    }
    if (player.isActive || app.isInVr) element('problem').textContent = '';
    // The keyboard can go straight back in.
    else if (hasStarted) (playButton.hidden ? vrButton : playButton).focus();

    if (hasStarted) title.stop();
    else title.start();
    app.isFlatPlayerPresent = player.isActive;
    app.isCovered = !hasStarted;
    if (player.isActive) app.sound.play();
    else if (!app.isInVr) app.sound.pause();
  };
  const showProblem = (problem: string): void => {
    element('problem').textContent = problem;
  };
  trackLevel(app);
  listVrControls();
  showState();
  player.onActiveChange = showState;
  playButton.addEventListener('click', () => {
    app.sound.play();
    player.activate().catch(() => {
      app.sound.pause();
      showProblem(NO_POINTER);
    });
  });
  for (const change of ['sessionstart', 'sessionend'] as const) {
    app.renderer.xr.addEventListener(change, showState);
  }

  vrButton.addEventListener('click', () => {
    app.sound.play();
    app.enterVr().catch((problem) => {
      app.sound.pause();
      console.warn('VR did not start:', problem);
      showProblem(NO_VR);
      // Nobody should be locked out by a headset that is flat, busy or in a drawer.
      offer(EITHER);
    });
  });
  offerComfort(element('comfort'), (comfort) => {
    app.comfort = comfort;
  });
  findWaysIn(navigator.xr, offer);
  // Browsers hide WebXR from insecure pages, so there is no other sign of what is wrong.
  if (isHeadset && !window.isSecureContext) {
    showProblem(
      'VR only works on a secure page, and this address starts with http://. On the computer, run “npm run dev:quest” and open the https:// address it prints.',
    );
  }
  app.start();
  if (isStoreApp()) void openInVr(app, () => hasStarted);
}

/** If the headset says no, the title page is there as usual, with nothing to explain. */
async function openInVr(app: App, hasStarted: () => boolean): Promise<void> {
  await Promise.all([app.ready, splatAtlasReady]);
  if (hasStarted()) return;
  app.sound.play();
  await app.enterVr().catch((problem) => {
    app.sound.pause();
    console.warn('VR did not start by itself:', problem);
  });
}

const options = readOptions();
const canvas = element<HTMLCanvasElement>('view');
if (options.agent) await startForAgent(options, canvas);
else startForPerson(options, canvas);
