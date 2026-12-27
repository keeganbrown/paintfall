# Whiteout

A WebXR game. The player starts in an all-white world where only the exit is visible, and finds the
way by shooting paint at it, climbing it, and gliding over it. Also playable on a flat screen.

## Commands

|                                       |                                                  |
| ------------------------------------- | ------------------------------------------------ |
| Install                               | `npm install && npx playwright install chromium` |
| Unit tests (~2 s)                     | `npm test`                                       |
| End-to-end tests (~1 min)             | `npm run test:e2e`                               |
| Lint, types, all tests                | `npm run verify`                                 |
| Fix formatting                        | `npm run lint:fix`                               |
| Run on this computer                  | `npm run dev`                                    |
| Run for a phone (HTTP, on the LAN)    | `npm run dev:phone`                              |
| Run for a headset (HTTPS, on the LAN) | `npm run dev:quest`                              |
| Production build                      | `npm run build`                                  |
| Play from the command line            | `npm run pilot -- --help`                        |

## Publishing

Merging to `main` publishes to <https://keeganbrown.github.io/whiteout/>. `.github/workflows/ci.yml`
runs lint, types, all tests and the build on every pull request and on `main`, and publishes only if
they pass on `main`. The site is a static folder; there is no backend.

## Architecture

`src/core` is the whole game as plain data and maths: no DOM, Three.js or WebXR. Everything else is
a thin shell around it. Keep it that way; it is why the rules can be tested in seconds.

- **Everything becomes a `BodyInput`** (`core/player/bodyInput.ts`): head pose, hand poses, buttons.
  VR reads it from WebXR. On a flat screen, `FlatPilot` puppeteers a virtual body whose hands reach
  and grip and whose arms spread. So there is **one set of movement rules**; never add a
  flat-screen shortcut to `player.ts`.
- **The world is a distance field** (`core/world/surface.ts`). Walking, climbing, paintballs and
  hand contact all ask it the same question. A new shape needs a `solidDistance` and `solidBounds`
  case and a mesh in `render/worldView.ts`, and is then climbable and paintable.
- **Pieces fall from the sky** (`core/world/skyfall.ts`) and stay where they land, on the ground or on
  each other. `Skyfall.terrain` holds only what is standing still, and is what players walk on and
  climb; `Skyfall.targets` adds what is falling, for paint to hit. How often, how fast and how well
  aimed they are is all set by one curve in `storm.ts`, which gets harder with every level. Where they
  may land is in `placement.ts`, which keeps the start, launch tower tops and exit clear so that a
  level can always be finished.
- **A shadow marks exactly where a falling piece will hit someone** (`render/shadowUniforms.ts` and
  `shadowed` in the paint shader). The light is straight overhead, so it is the piece's outline on
  the map; it is left off ground too far below to be in danger, such as inside an arch. It turns red
  when `Skyfall.threatTo` says the player is under it. Keep the two in agreement.
- **Sound** (`src/audio`) is synthesised, with no files to load. Short sounds are plain data in
  `recipes.ts`, played by `Kit`; `foley.ts` says which event makes which. `Soundscape` adds what goes
  on all the time: wind, the exit's hum, falling pieces. `Stage` is the way out to the speakers: the
  echo, a limiter, and `over`, which skips the limiter so that warnings are never drowned out. All of
  it takes any audio context, so tests can record it offline and measure it (`e2e/listening.ts`).
  `GameSound` starts it on a click, as browsers insist. Agent mode is silent.
- **Sound must stay cheap** on a headset. Moving a `PannerNode` with automation is very slow; set its
  position directly and fade with a `GainNode`. Give filters that sweep stepped updates (`inSteps`).
  Only falling pieces, landings and the exit get the precise (HRTF) panner.
- **`Senses`** (`core/player/senses.ts`) notices what the rules do not announce: footfalls, a hand
  coming within reach of a hold, gusts, and the beats of the warning. Sound (`foley.ts`) and haptics
  (`input/haptics.ts`) each turn those and the `GameEvent`s into something to hear or feel.
- **The view bobs** with each step (`core/player/gait.ts`), half as much in VR. It is applied only
  when drawing; the game rules never see it.
- **Paint** (`core/paint/splatStore.ts`, `render/paintShader.ts`): splats are listed per 2 m cell in
  a texture, at the position they have once their piece has landed, so paint falls with it; each pixel checks the splats in its own cell. The store's array layout and the shader's
  indexing must change together.
- **Movement feel** lives in `core/player/tuning.ts`, including how far letting go of a wall mid-pull
  throws the player. Launch towers are sized in
  `core/world/level.ts` for a much shorter glide than those numbers allow.

## Playing the game as an agent

Load the page with `?agent=vr` or `?agent=flat` (plus `&seed=` and `&level=`) and `window.pilot`
appears. Use it from a browser tool, or through the CLI, which starts everything for you:

```sh
npm run pilot -- --vr --seed 3 \
  'await pilot.move({ head: { yaw: 90 } })' \
  'return pilot.move({ right: { yaw: 90, trigger: true } }, 1)' \
  shot:painted        # writes .pilot/painted.png
```

- **To see motion**, `strip:<name>:<seconds>:<frames>` lets time pass and saves the frames side by side.
- **Time only passes while you run it.** `pilot.run(seconds)` and `pilot.move(command, seconds)`
  advance the game and return its state. Between calls it is frozen, so take as long as you like.
- `?agent=vr` emulates a Quest 3 with IWER, so the real WebXR code runs. Call `pilot.enterVr()`
  first (the CLI does it for you).
- **VR:** `pilot.move({ head, left, right, walk, run, turn, jump }, seconds)`. Positions are metres from
  the player's floor origin (x right, y up, **-z forward**). Angles are degrees (yaw left, pitch up).
  Buttons and sticks stay as set until changed. A pose blends over `seconds`, so turn the head
  _before_ walking, or the path will curve. `pilot.spreadArms(dip)` makes wings.
- **To climb:** put a hand within 0.15 m of a surface (`state().hands.right.surfaceDistance`), set
  `grip: true`, then move that hand down.
- **Flat:** `pilot.hold({ moveY: 1, yaw: 30, climb: true, fire: true, glide: true })`, then `run`.
- **You cannot see white on white either.** `pilot.reveal()` shades unpainted surfaces,
  `pilot.probe(yaw, pitch)` measures distances, and `state().surroundings` has the basics. `state().sky`
  lists what is falling, where it will land and when; `state().dangerIn` is the seconds until
  something lands on the player, if anything will.
- Falling off the world is death, and so is being landed on: the game goes back to level 1.
  `state().journey` says how far the run has got and how the last one ended (`death`).
- `pilot.autopilot()` plays toward the exit by itself in either mode. It is good for reaching a
  later point quickly. It dodges what it can, but is crushed on about a quarter of its tries at
  level 10 and over half by level 50, so its failing does not prove that a level is impossible.

## Testing

- When testing several checkouts at once, give each its own `E2E_PORT`, or they test each other's code.
- Movement or generation changes: `test/game.test.ts` plays 27 generated levels from start to exit.
- Anything visual: take a screenshot and look at it. Unit tests cannot see the shader.
- Nobody hears the sound tests. They measure loudness, brightness, peaks and masking, which cannot
  say whether a sound is pleasant. Say so when reporting changes to sound.
- Emulated VR does not cover comfort, frame rate on the headset, or how controllers feel. Say so
  when reporting VR work as tested.
