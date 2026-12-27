import { App } from './app.ts';
import { RealTimeClock } from './clock.ts';
import type { FlatSource } from './input/flatSource.ts';
import { KeyboardMouse } from './input/keyboardMouse.ts';
import { TouchScreen } from './input/touchScreen.ts';

const MAX_SEED = 99999;

type AgentMode = 'flat' | 'vr';

interface Options {
  readonly seed: number;
  readonly level: number;
  readonly agent: AgentMode | null;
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
  };
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

function trackLevel(app: App): void {
  const show = (): void => {
    element('level').textContent = `${app.game.level.number}`;
  };
  app.onLevelStarted = show;
  show();
}

async function startForAgent(options: Options, canvas: HTMLCanvasElement): Promise<void> {
  const { PilotApi } = await import('./agent/pilotApi.ts');
  // The emulator has to replace navigator.xr before the renderer looks at it.
  const headset =
    options.agent === 'vr'
      ? new (await import('./agent/emulatedHeadset.ts')).EmulatedHeadset()
      : null;
  const app = new App(canvas, options.seed, options.level);
  trackLevel(app);
  document.body.dataset.state = 'playing';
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

/** Browsers hide WebXR from insecure pages, so a headset there has no other sign of what is wrong. */
function isHeadsetOnInsecurePage(): boolean {
  return !window.isSecureContext && /OculusBrowser|\bVR\b/.test(navigator.userAgent);
}

function startForPerson(options: Options, canvas: HTMLCanvasElement): void {
  const app = new App(canvas, options.seed, options.level);
  const player = createFlatSource(canvas);
  app.controls = player.read;
  app.clock = new RealTimeClock(() => !app.isInVr && !player.isActive);

  const showState = (): void => {
    document.body.dataset.state = player.isActive ? 'playing' : 'menu';
    app.isFlatPlayerPresent = player.isActive;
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
    player.activate().catch(showProblem);
  });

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
  });
  if (isHeadsetOnInsecurePage()) {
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
