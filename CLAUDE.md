# Paintfall

A WebXR game. The player starts in an all-white world where only the exit is visible, and finds the
way by shooting paint at it, climbing it, and gliding over it. Also playable on a flat screen.

## Commands

|                                       |                                                  |
| ------------------------------------- | ------------------------------------------------ |
| Install                               | `npm install && npx playwright install chromium` |
| Unit tests (~10 s)                    | `npm test`                                       |
| End-to-end tests (~1 min)             | `npm run test:e2e`                               |
| Lint, types, all tests                | `npm run verify`                                 |
| Fix formatting                        | `npm run lint:fix`                               |
| Run on this computer                  | `npm run dev`                                    |
| Run for a phone (HTTP, on the LAN)    | `npm run dev:phone`                              |
| Run for a headset (HTTPS, on the LAN) | `npm run dev:quest`                              |
| Production build                      | `npm run build`                                  |
| Play from the command line            | `npm run pilot -- --help`                        |
| Remake icons and store pictures       | `npm run pictures -- --help`                     |

## Publishing

Merging to `main` publishes to <https://keeganbrown.github.io/paintfall/>. `.github/workflows/ci.yml`
runs lint, types, all tests and the build on every pull request and on `main`, and publishes only if
they pass on `main`. The site is a static folder; there is no backend. `docs/meta-submission.md` says
how to get it in front of Meta Quest players, and what is ready for that.

- **Whoever has a connection must always get the newest release.** `offline/serviceWorker.js` keeps the
  game for starting quickly and offline, but takes the page itself from the site every time; only files
  whose names change with their contents come from what is kept. `offline/plugin.ts` lists them at build
  time. `e2e/site.spec.ts` builds two releases and moves a player from one to the other: keep it so. To
  withdraw the worker, publish one that deletes its caches and calls `registration.unregister()`;
  merely removing it leaves it with whoever has it. Development and agents never use it.
- **The game used to be called Whiteout**, and lived in `/whiteout/` on the same site. The new page and its
  worker clear away what browsers kept from there, and take over the comfort setting. That is the only
  reason for the old name to be anywhere in here. GitHub does not forward the address of a site whose
  repository is renamed: a page in a repository with the old name has to do it.
- **`public/privacy.html` makes promises**: no accounts, no analytics, nothing sent. If the game ever stores
  or requests anything new, change that page first.
- **The public address is written out** in `index.html`, `public/privacy.html`, `e2e/site.spec.ts` and `docs/`, as
  link previews need it. Everything else is relative, and works in any folder.

## Where things are

`src/core` is the whole game as plain data and maths. Everything else in `src` is a thin shell round it.
**[docs/architecture.md](docs/architecture.md) explains how each part works and why: read the section on
whatever you are about to change.**

In the core, each folder may use only those above it in this list, and the tools `math.ts`, `rng.ts` and
`spring.ts`. The parts of the shell know nothing of each other, and no two files may need each other.
`test/architecture.test.ts` holds the code to all this, and says exactly who may use what.

| `src/core/` |                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------- |
| `terrain`   | Solids, how far anything is from them, and what stands on or passes between them          |
| `level`     | Building a level out of pieces, and how hard each level is (`storm.ts`)                   |
| `player`    | What a body does (`BodyInput`) and how it moves. Every number for that is in `tuning.ts`  |
| `paint`     | Paintballs, splats, and the lists that pixels look them up in                             |
| `sky`       | What falls next (`dropper.ts`), and what is in the air and about to hit (`skyfall.ts`)    |
| `swarm`     | The flock, its hunters, and how they find their way                                       |
| `pilot`     | Playing with a keyboard (`FlatPilot`) or by itself (`Autopilot`), through the same body   |
| `show`      | Motion that is only for looks. No rule may depend on it                                   |
| files       | `game.ts` is the rules as a whole. The rest say what goes on round it: ink, words, comfort |

| `src/`    |                                                                                             |
| --------- | ------------------------------------------------------------------------------------------- |
| `app.ts`  | Joins the game to the clock, the controls, the headset, the picture and the sound           |
| `render`  | `gameView.ts` arranges all there is to see. Each folder draws one part of it                |
| `audio`   | Every sound, made on the spot                                                               |
| `input`   | Keyboard, touch, controllers, and what they make hands feel                                 |
| `title`   | The title and pause pages                                                                   |
| `levels`  | Builds the next level in a worker, ahead of time                                            |
| `agent`   | `window.pilot`, for playing from scripts                                                    |
| `main.ts` | Starts the game for a person or an agent                                                    |

## Rules

- **The core knows nothing of browsers, graphics, real time or real chance.** That is why the rules can be
  tested in seconds, and why a seed always gives the same world.
- **There is one set of movement rules.** Everything becomes a `BodyInput`, from VR, a flat screen or an
  agent. Never add a flat-screen shortcut to `player.ts`.
- **A level must survive being copied** from a worker, so keep it plain data.
- **Paint exists twice.** The arrays that `paint/` lays out and what `render/world/paintShader.ts` reads must
  change together, and so must the shapes: `unfold`, `isOn`, and the constants they share.
- **Nobody may be trapped, crushed without warning, or unable to finish a level.** Tests hold this.
- **Everything must stay quick on a headset**, which has some 11 ms to draw both eyes and run the game.
- **Red means danger**, and nothing else is red but paint.

## If you change...

|                                             |                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------- |
| How anything falls, hunts, moves or is built | Survey how often the autopilot dies, before and after, at many levels |
| Kinds of solid                              | Five places must agree. See "The world" in the architecture notes     |
| The gun, or the hand's hold on it           | Change both. They fit to the millimetre                               |
| Anything visual                             | Take a screenshot, close up and from afar, and look at it             |
| What is stored or requested                 | `public/privacy.html` first, as it makes promises                     |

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
- `pilot.draw(false)` stops drawing until `pilot.draw(true)`, to get through a long stretch quickly.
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
- `&comfort=strong` (or `light`; `--comfort` in the CLI) turns on the narrowing of the view in VR, and
  `state().narrowed` says how far it has closed.
- **You cannot see white on white either.** `pilot.reveal()` shades unpainted surfaces,
  `pilot.probe(yaw, pitch)` measures distances, and `state().surroundings` has the basics. `state().sky`
  lists what is falling, where it will land and when; `state().dangerIn` is the seconds until
  something lands on the player, if anything will.
- `pilot.skipToSwarm(seconds)` empties the sky at once and begins the swarm, as fierce as it gets after
  that many seconds. `state().swarm` has its pace, and where each hunter is and what it is about.
- Falling off the world is death, and so is being landed on or caught by a hunter: the game goes back to
  the level it started at, which is `&level=` if given.
  `state().journey` says how far the run has got and how the last one ended (`death`).
- `pilot.autopilot()` plays toward the exit by itself in either mode. It is good for reaching a
  later point quickly. It dodges what it can, at once, but still gets through level 10 on only about 70%
  of its tries, level 20 on 30% and level 30 on 4%, so its failing does not prove that a level is
  impossible. Made to take 0.6 s to react, as people do, it gets through 50%, 9% and under 1%, which is what
  the levels are tuned by.

## Testing

- GitHub draws without a GPU, where the paint shader's quick way out for plain white saves nothing. So
  its tests draw at half resolution, and long tests that do not look at the picture must not draw it.
- When testing several checkouts at once, give each its own `E2E_PORT`, or they test each other's code.
- Movement or generation changes: `test/finishing.test.ts` plays 20 generated levels from start to exit.
- Anything visual: take a screenshot and look at it. Unit tests cannot see the shader.
- Nobody hears the sound tests. They measure loudness, brightness, peaks and masking, which cannot
  say whether a sound is pleasant. Say so when reporting changes to sound.
- Emulated VR does not cover comfort, frame rate on the headset, or how controllers feel. Say so
  when reporting VR work as tested.
