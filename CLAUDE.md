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

## Architecture

`src/core` is the whole game as plain data and maths: no DOM, Three.js or WebXR. Everything else is
a thin shell around it. Keep it that way; it is why the rules can be tested in seconds.

- **Everything becomes a `BodyInput`** (`core/player/bodyInput.ts`): head pose, hand poses, buttons.
  VR reads it from WebXR. On a flat screen, `FlatPilot` puppeteers a virtual body whose hands reach
  and grip and whose arms spread. So there is **one set of movement rules**; never add a
  flat-screen shortcut to `player.ts`.
- **The world is a distance field** (`core/world/surface.ts`). Walking, climbing, paintballs and
  hand contact all ask it the same question. It is made of a few kinds of solid (`solids.ts`), each an
  outline (`outlines.ts`) given thickness, or part of a ball. A new kind needs, in step: a
  `localDistance` that never overestimates, `localBounds`, a height in `heights.ts` (what lands and
  stands on it), a patch in `footprint.ts` (its shadow, and who it hits), and a mesh in
  `render/solidMesh.ts`. `test/solidMesh.test.ts` checks that they agree: add it to the list there.
- **Levels are architecture** (`core/world/level.ts`). `masonry.ts` has the building blocks, `pieces/`
  the 23 kinds of fragment that fall or lie about, `islands.ts` the seven kinds of place and
  `coastline.ts` the rock under them, and `landmarks.ts` the launch towers and the summit. To keep it
  good to move through: steps are `RISER` high, so that people walk up them; nothing meant to be
  climbed sticks out more than `LIP` over what is below, or flat-screen climbers get stuck; nothing
  can shut anyone in; and no two parts leave a gap much narrower than a body. Tests hold most of this.
  How often each kind of piece falls, and how big, is balanced in `MIX` (`pieces.ts`) to keep levels as
  hard as they were tuned to be; survey the autopilot's deaths before and after changing it.
- **Every level starts under a shelter** (`buildShelter` in `landmarks.ts`), so that nobody can be crushed
  until they choose to leave. Pieces may land on its roof or beside it, but never under it
  (`sparesShelter` in `placement.ts`). `test/shelter.test.ts` has people of every height stand there for
  five minutes of the worst storms.
- **Pieces fall from the sky** (`core/world/skyfall.ts`) and stay where they land, on the ground or on
  each other. `Skyfall.terrain` holds only what is standing still, and is what players walk on and
  climb; `Skyfall.targets` adds what is falling, for paint to hit. How often, how fast and how well
  aimed they are is all set by one curve in `storm.ts`, which gets harder with every level. Past level
  10 a new kind of trouble begins every other level: volleys in a row across the way ahead (11), wider
  chasms and taller towers (13), narrower islands (15), faster, thicker and closer falls of fewer pieces,
  so that the swarm comes sooner (17), pieces led to where someone is going, even across a chasm (19), and
  more giants (21). Chasms and islands change only a little, as people are safe over a chasm and pieces
  find no footing on a small island: much more made the highest levels easier. No more than ten are ever in the air, so that all have shadows. If you change any of it, survey
  the autopilot. Where they may land is in `placement.ts`, which keeps the start, launch tower tops and exit clear so that a
  level can always be finished, and leaves no low gaps beside landmarks for climbers to get wedged in.
  Several pieces are ready at once, and whichever fits the next spot goes first, so shapes do not fall
  in exactly the order they are listed. `threatTo` is about where someone is; `warningTo` also looks
  ahead for someone in flight, and is what players see, hear and feel. `Swarm.warningTo` is the same for hunters, in the last 0.9 s.
- **When a level runs out of pieces, the swarm comes** (`core/world/swarm.ts`), some 200 to 250 s in, when
  `Skyfall.isSpent`. A flock of grey specks wheels overhead (`flock.ts`, whose formula the shader repeats).
  They peel off, turn red and hunt the player (`hunter.ts`): swooping to where they can be seen, homing in,
  and committing themselves about half a second away, when they can hardly turn. That is when to dodge.
  `furyAt` holds how fast, how many and how sharp they are at a `pace` that rises for ever. They
  misjudge people on the move, less and less, so that running pays; climbers, who cannot dodge, get more
  of that luck. Paint bursts them.
- **Hunters find their way** round and into things with `Wayfinder`: a map of the air around the player
  (`airMap.ts`), flooded outward from them a little per step whenever they move, and shared by all. What
  room there is where is measured once, so the terrain must not change once the swarm is loose. If the
  player seems shut in, a much finer map looks for the smallest gap. Hunters take any that is half a metre
  wide, and most that are little wider than themselves. They never pass through anything: feeling
  their way they slide along it, and only one that has thrown itself at the player bursts on it. Nor do
  they tire. With no way in at all, more and more of them circle close outside and knock. If you change
  any of these numbers, survey how the autopilot fares, running, walking, standing still and hiding,
  at several levels and starting points.
- **Hunters mean to be seen** (`#swoop`): they swing round to in front of the player first. For those that
  cannot be, as when climbing, a stroke of red shows at the edge of the view on the side one is coming from
  (`core/show/edgeHint.ts`), and the warning is heard and felt on that side.
- **The swarm is drawn** by `render/swarmView.ts` in a call each: the flock, the hunters, their trails and
  their bursts. A speck that leaves is hidden in the flock (`leftAt`) just as a hunter is drawn in its
  place. Far off, hunters are drawn larger than life and weaving about their path (`core/show/weave.ts`),
  as one coming straight at you hardly seems to move. `hunterSound.ts` gives the nearest few a voice each.
- **A shadow marks exactly where a falling piece will hit someone** (`render/shadowUniforms.ts` and
  `shadowed` in the paint shader). The light is straight overhead, so it is the piece's outline on
  the map, which `core/world/footprint.ts` reduces to a few patches, each with the height of its
  underside; it is left off ground too far below to be in danger, such as inside an arch. It turns red
  when `Skyfall.warningTo` says it will hit the player. Both use the same footprints, so they agree.
- **Nobody can be stuck** (`core/player/rescue.ts`). `followHead` in `player.ts` keeps a head that has
  really moved, in the player's room, from passing through walls. Someone who stands up where there is no
  headroom is `isStooping`: only their legs collide until they are out. `Skyfall` drops nothing that would
  shut the player in (`core/world/shutIn.ts`). Should they be trapped anyway, `Lookout` notices that they
  keep trying, rehearses every way out on a copy of them, a few steps per frame, and if there is none,
  `Game` moves them to the nearest open ground while ink covers the view, and says `rescued`.
- **Sound** (`src/audio`) is synthesised, with no files to load. Short sounds are plain data in
  `recipes.ts`, played by `Kit`; `foley.ts` says which event makes which. `Soundscape` adds what goes
  on all the time: wind, the exit's hum, falling pieces, the swarm. `Stage` is the way out to the speakers: the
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
  when drawing; the game rules never see it. Neither do they see the easing (`core/show/footing.ts`)
  that keeps a step up or down from lurching in a headset.
- **Every level starts facing the exit**, whichever way the player has physically turned, so yaw 0 is
  not always toward -Z; `state().exit.bearing` says where the door is.
- **On a flat screen paint lands on the crosshair** (`core/pilot/marksman.ts`). `FlatPilot` points its
  hands to allow for where they are, gravity and the player's own speed. That is input, like someone
  aiming by eye in a headset; how paint flies is the same for both.
- **The player's own body is only for show** (`core/show`, drawn by `render/bodyView.ts`). In VR hands
  are drawn where they are held. On a flat screen they are arranged to be seen, with sway, and need
  not be where the rules have them; paint is drawn leaving the muzzle and easing onto its true path.
  Springs, poses and particle pools are plain functions of game time, with tests. Fingertips dip
  themselves in paint when `GRAB_REACH` says there is something to hold; red is kept for danger.
  The gun (`render/gunGeometry.ts`) and the hand's hold on it (`render/handPose.ts`) are made to fit
  each other to the millimetre: change both together, and `test/show/gunGrip.test.ts` checks them.
  The glove is sculpted as a distance field (`render/handSculpt.ts`) and meshed by `render/sculpt.ts`
  and thinned where it is flat by `render/thinned.ts`, in a worker as the page opens
  (`render/bodyModels.ts`). Hands grow in if that is late, and nothing waits for them. Its fingers are splayed in the sculpt so that they do not fuse. Everything black
  shares one shader (`render/inkMaterial.ts`), which reflects an imagined studio to show its shape.
- **Paint** (`core/paint/splatStore.ts`, `render/paintShader.ts`): space is divided into 1 m cells, and
  each with paint in it has a list of the splats that reach it, newest first, at the position they have
  once their piece has landed, so paint falls with it. Each pixel goes down the list for its own cell
  until it is covered, so short lists are fast lists: the store forgets a splat once all of it is hidden
  under newer paint. It must be all of it, as a splat folds onto whatever is near;
  `test/paintedLevel.test.ts` checks that nothing goes missing. The store's array layout and the shader's
  indexing must change together, as must `unfold` in the two.
- **Splats run together**, with a shiny lip only around the outside of them all. A pixel cannot afford to
  look for paint under every lip (it cost a quarter more on a heavily painted wall), so the store works
  out where each splat has joined others (`joinsOf`), and the shader lets go of the lip there.
- **Each splat knows which pieces it is on** (`core/paint/layers.ts`): the falling piece it hit, or
  everything that stood there at the time, never what lands later. This relies on pieces landing in the
  order they fall.
- **Paint runs over flutes** as if the column were plain. `broadNormal` gives splats that direction, and
  the mesh gives it to the hollows, as normals of half the length; the shader lights those by triangle.
- **The next level is built ahead**, with its mesh, by a worker (`src/levelsAhead.ts`), because building
  one takes many frames. A level must therefore survive being copied: keep it plain data.
- **Starting and first times must not stutter.** Materials are kept from level to level, every shader is
  compiled as the page opens, and whatever is slow and never changes is worked out once and looked up
  (`render/paintAllRound.ts`, `render/noiseTexture.ts`). Nothing is drawn behind the title page.
- **Drawing order matters.** Most pixels are plain white, which the paint shader settles first. Hands and
  door are drawn before the world, and the world from the top down, so that little is drawn twice.
- **What a splat looks like** is worked out once, by a worker as the page opens, for a small texture
  array (`core/paint/splatShape.ts` for the outline, `splatRelief.ts` for its thickness and slope).
  The shader only looks it up, folds it over edges, adds drips on walls and lights it. Splats spread
  and drips run on level time, from the times kept with each splat.
- **The door** (`render/exitView.ts`) takes a different shape from level to level, set in
  `core/doorway.ts`. The passage inside it is worked out by the shader for each eye; there is no
  geometry behind it. From far away it is drawn larger than life and turns into a black frame round a
  white opening, so that it still reads as a door at a few pixels. The rules never see any of this.
- **New players get one hint at a time** on the level card (`core/lessons.ts`), about whatever last
  killed them, until they have been through a door.
- **Ink closes over the view between levels** (`core/veil.ts`, `render/veilView.ts`). It hides the
  swap, but holds nothing up: the next level is already running. A game begins inside it too, so
  **the first second of any level is dark**, and a screenshot taken then shows only ink.
- **Comfort** (`core/comfort.ts`, `render/comfortView.ts`) narrows the view in VR while the game moves
  the player, never while they move themselves. It is off unless chosen on the menu, gives way to
  warnings and turns red with them, and is the one thing fixed to the head.
- **The way in** (`title/waysIn.ts`): with a headset the page offers only VR, and otherwise only
  playing here. If VR will not start, it offers both.
- **A player in a headset can be held up** (`App.isHeldUp`): the headset's own menu is open, or there are
  no controllers (`core/controllerWatch.ts`), in which case the world asks for them. The clock and sound
  stop, and the hands are not drawn.
- **As an app from Meta's store** (`title/storeApp.ts`) the game goes into VR by itself. See
  `docs/meta-submission.md`.
- **The title page** (`src/title`) is a canvas of its own. The word is painted by splats that only the
  letters show. `body[data-state]` says which screen is up, and `style.css` arranges the rest.
- **Movement feel** lives in `core/player/tuning.ts`, including how far letting go of a wall mid-pull
  throws the player. Wings that open during a throw take over from it at once (`Player.isThrown`), but
  never cut a jump short, as Space does both on a flat screen. Launch towers are sized in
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
