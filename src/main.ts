import { App } from './app.ts';
import { RealTimeClock } from './clock.ts';
import { type Comfort, parseComfort } from './core/comfort.ts';
import type { FlatSource } from './input/flatSource.ts';
import { KeyboardMouse } from './input/keyboardMouse.ts';
import { TouchScreen } from './input/touchScreen.ts';
import { bodyModelsReady } from './render/body/bodyModels.ts';
import { splatAtlasReady } from './render/world/splatAtlas.ts';
import { offerComfort } from './title/comfortSetting.ts';
import {
  element,
  isHeadset,
  Menu,
  screenNow,
  setScreen,
  showLevel,
  showVeil,
} from './title/menu.ts';
import { isStoreApp } from './title/storeApp.ts';
import { crossThreshold } from './title/threshold.ts';
import { TitlePage } from './title/titlePage.ts';
import { EITHER, findWaysIn, VR_ONLY } from './title/waysIn.ts';

const MAX_SEED = 99999;
/** Browsers refuse the mouse for a second or so after Esc is pressed. */
const NO_POINTER = 'The browser is still holding on to the mouse. Give it a second, and try again.';

const NO_VR = 'VR did not start. You can try again, or play here.';
/** Browsers hide WebXR from insecure pages, so there is no other sign of what is wrong. */
const INSECURE =
  'VR only works on a secure page, and this address starts with http://. On the computer, run “npm run dev:quest” and open the https:// address it prints.';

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

/** Keeps what is written over the picture in step with the game. */
function trackLevel(app: App): void {
  app.onLevelStarted = ({ number }) => showLevel(number);
  showLevel(app.game.level.number);
  app.onVeil = showVeil;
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

function startForPerson(options: Options, canvas: HTMLCanvasElement): void {
  const app = new App(canvas, options.seed, options.level);
  const player = createFlatSource(canvas);
  app.controls = player.read;
  // The first level waits until the player is through the title's door.
  const isWaiting = (): boolean => !player.isActive || screenNow() === 'entering';
  app.clock = new RealTimeClock(() => (app.isInVr ? app.isHeldUp : isWaiting()));

  const title = new TitlePage(element('title-paint'), element('title'), element('menu'));
  const menu = new Menu(play, enterVr);
  let hasStarted = false;

  function play(): void {
    app.sound.play();
    player.activate().catch(() => {
      app.sound.pause();
      menu.problem = NO_POINTER;
    });
  }

  function enterVr(): void {
    app.sound.play();
    app.enterVr().catch((problem) => {
      app.sound.pause();
      console.warn('VR did not start:', problem);
      menu.problem = NO_VR;
      // Nobody should be locked out by a headset that is flat, busy or in a drawer.
      menu.offer(EITHER);
    });
  }

  /** Brings the page, the title and the sound into step with where the player now is. */
  function showState(): void {
    const isPlaying = player.isActive || app.isInVr;
    const isEntering = player.isActive && screenNow() === 'title';
    hasStarted ||= isPlaying;
    if (app.isInVr) setScreen('immersed');
    else if (isEntering) setScreen('entering');
    else setScreen(player.isActive ? 'playing' : hasStarted ? 'paused' : 'title');
    if (isEntering) void crossThreshold(element('threshold'), title.door, showState);
    if (app.isInVr) {
      menu.offerReturnToVr();
      menu.offer(VR_ONLY);
    }
    if (isPlaying) menu.problem = '';
    else if (hasStarted) menu.focus();

    if (hasStarted) title.stop();
    else title.start();
    app.isFlatPlayerPresent = player.isActive;
    app.isCovered = !hasStarted;
    if (player.isActive) app.sound.play();
    else if (!app.isInVr) app.sound.pause();
  }

  trackLevel(app);
  showState();
  player.onActiveChange = showState;
  for (const change of ['sessionstart', 'sessionend'] as const) {
    app.renderer.xr.addEventListener(change, showState);
  }
  offerComfort(element('comfort'), (comfort) => {
    app.comfort = comfort;
  });
  findWaysIn(navigator.xr, (ways) => menu.offer(ways));
  if (isHeadset && !window.isSecureContext) menu.problem = INSECURE;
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
