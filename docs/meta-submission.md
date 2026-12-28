# Getting Whiteout in front of Quest players

A checklist for each way Meta offers to show or distribute a WebXR game, with the texts and pictures to
do it. Researched on 27 December 2026 from Meta's own pages; the dates in brackets are when Meta last
changed each page. Nothing here has been submitted. Meta changes these pages often, so read a page again
on the day you use it.

## In short

| Route                                                               | What it gives                                                    | Effort                 | Do it                                       |
| ------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------- | ------------------------------------------- |
| [1. Browser new tab page](#1-the-browsers-new-tab-page)             | Four weeks at the top of the page every Quest browser opens with | A form                 | **First, after an evening of testing**      |
| [2. Open on Quest link](#2-a-link-that-opens-on-the-headset)        | One tap from a phone or computer to the headset                  | None                   | Now                                         |
| [3. Meta Horizon Store](#3-the-meta-horizon-store)                  | A listing in the Store, an icon in the library                   | Days, ID check, review | Second, if the first goes well              |
| [4. Meta Horizon Start](#4-meta-horizon-start-and-its-competitions) | Meta's developer programme, and the way into its competitions    | An application         | With the Store                              |
| [5. The Polys](#5-not-meta-but-with-a-date-the-polys)               | WebXR's own awards. Not Meta's                                   | A form                 | **Before 31 January 2027** (check the date) |

**What will decide it** is not the paperwork but three things only a headset can show: that the frame rate
holds, that people do not feel ill, and what happens on
[Meta VR Glasses](#meta-vr-glasses-the-one-to-think-about), which come in spring 2027 without controllers.

## Before anything: test on a headset

Everything so far was tested with an emulated Quest 3, which cannot judge any of this. Meta's reviewers
test on every headset it supports, so a Quest 2 or 3S matters as much as a 3.

- [ ] **Frame rate.** Play for 45 minutes with
      [OVR Metrics Tool](https://www.meta.com/experiences/ovr-metrics-tool/2372625889463779/) running, or until
      you have seen level 10 and a full swarm. Never below 60 frames a second for long; 72 is what Meta
      recommends ([VRC.Quest.Performance.1](https://developers.meta.com/vr/resources/vrc-quest-performance-1/),
      11 December 2026). Reviewers log exactly this.
- [ ] **Start.** Something drawn that follows the head within 4 seconds of choosing Enter VR
      ([Performance.3](https://developers.meta.com/vr/resources/vrc-quest-performance-3/)).
- [ ] **Pause.** Press the Meta button in mid-climb, then come back. The game must stop, ignore the
      controllers, go quiet and resume ([Functional.2](https://developers.meta.com/vr/resources/vrc-quest-functional-2/)).
      The code does this.
- [ ] **Hands while paused.** Meta wants an app's hands hidden, or resting at the sides, while its menu is up
      ([Input.4](https://developers.meta.com/vr/resources/vrc-quest-input-4/), required in the Store). Whiteout
      hides them, and they should grow back when the menu closes.
- [ ] **No controllers.** Enter VR with bare hands, and put both controllers down in mid-game until they sleep.
      After about two seconds the world should say "Pick up your controllers." and wait. An emulator cannot
      show how a real headset reports hands.
- [ ] **Take the headset off** for a minute, put it on again, and carry on.
- [ ] **Leave.** Meta button, then quit: you should be back on the page, with the menu up.
- [ ] **Sitting down.** Can a whole level be finished from a chair that does not turn? If not, the game is
      "standing" in the forms below.
- [ ] **Comfort.** Three people who do not play much VR, ten minutes each. Write down what they say.
- [ ] **Offline.** Play once, turn off Wi-Fi, open the page again: it should start.

## 1. The browser's new tab page

**What.** Meta's browser shows a shelf of WebXR experiences on its new tab page. One that is accepted goes to
the top for four weeks, and after that is ranked by how many people play it each month.
Meta: [Submit WebXR content for the Browser new tab page](https://developers.meta.com/vr/documentation/web/browser-new-tab/)
(22 July 2026).

**How.** Fill in the form at <https://fb.me/ntp> (a Google form). No package, Store account or fee is
involved. It goes through a first look, then reviews of quality on every headset, of content, comfort and
interaction, and of performance. They may write back and let you improve it. If refused, you may try again.
Meta gives no times.

**What it asks of the game**, and how Whiteout stands:

| Meta asks                                                                                                     | Whiteout                                                                                    |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| The address opens one experience, not a landing page or a collection                                          | Yes: the page is the game's own title                                                       |
| Entertainment or use, "not only a technical demonstration"                                                    | Yes                                                                                         |
| You own it                                                                                                    | Yes: all code, art and sound is made here. Three.js and iwer are used under the MIT licence |
| Follows the [content guidelines](https://developers.meta.com/vr/policy/content-guidelines/) (2 December 2026) | Yes: no violence against anyone, no people, no blood                                        |
| Follows the [VRC requirements](https://developers.meta.com/vr/resources/publish-quest-req/) in general        | To be tested, as above                                                                      |
| Experiences with hand tracking show an exit, or the whole hand                                                | Does not apply: controllers only                                                            |

**What the form asks**, read on 27 December 2026. Everything is required.

| Question                                         | Answer                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Company or individual                            | You                                                                                          |
| First name, last name, email, job title, country | You. Type them only into the form, never into this repository                                |
| Do you have a Meta Quest developer account       | You. "No" is allowed as an answer                                                            |
| Project title                                    | Whiteout                                                                                     |
| Project URL                                      | `https://keeganbrown.github.io/whiteout/`                                                    |
| Short description, at most 100 characters        | [Below](#descriptions)                                                                       |
| Long description, at most 500 characters         | [Below](#descriptions)                                                                       |
| Hand tracking                                    | No                                                                                           |
| Built on IWSDK                                   | No                                                                                           |
| Banner image URL, 2560 × 1440                    | `https://raw.githubusercontent.com/keeganbrown/whiteout/main/docs/store/cover-landscape.png` |

Sending it says that you own the project and let Meta feature it, and **agrees to marketing messages from
Meta**, which you can unsubscribe from.

- [ ] Test on a headset (above).
- [ ] Merge this work, wait for the site to publish, and open the banner's address to see that it loads.
- [ ] Decide about [a domain of your own](#open-questions) first: it is the address they will feature.
- [ ] Send the form.
- [ ] For the four weeks after acceptance, publish only what you have played on a headset.

## 2. A link that opens on the headset

**What.** Someone on a phone or computer presses a link, and the page opens on their Quest. Meta:
[Web Launch](https://developers.meta.com/vr/documentation/web/web-launch/) (22 July 2026). Nothing to apply for.

```text
https://www.oculus.com/open_url/?url=https%3A%2F%2Fkeeganbrown.github.io%2Fwhiteout%2F
```

- [ ] Try it with your own headset.
- [ ] Use it wherever you write about the game. Meta asks that the button or link name Meta Quest, such as
      "Open on Meta Quest", so that people know what it works with
      ([brand guidelines](https://developers.meta.com/vr/resources/publish-brand-guidelines/)).
- [ ] The title page could offer it to people without a headset plugged in. That is a change to the page, and
      not made here. The link goes to Meta, who then know that it was pressed; the privacy page would have to
      say so.

There is no QR code scheme of Meta's own that I could find. A QR code of the plain address works on phones.

## 3. The Meta Horizon Store

**What.** The site is wrapped in a small Android app that opens it straight into VR. Players find it in the
Store and it stays in their library. New releases of the site reach them without a new package. Meta:
[PWA overview](https://developers.meta.com/vr/documentation/web/pwa-overview/) (22 July 2026),
[manifest](https://developers.meta.com/vr/documentation/web/pwa-overview-gs/) (23 September 2026),
[packaging](https://developers.meta.com/vr/documentation/web/pwa-packaging/) (14 December 2026),
[immersive PWAs](https://developers.meta.com/vr/documentation/web/pwa-webxr/) (22 July 2026).

Web apps can only be free, with paid extras if you like. That comes from a
[developer who read it in the dashboard](https://github.com/mirzaaghazadeh/iwsdk-webxr-skills/pull/2) in October
2026, not from Meta's pages. I found no fee for an account or a submission, nor a statement that there is none.

### Only you can do these

- [ ] **Account.** A Meta developer account with two-factor sign-in or a payment method
      ([policy](https://developers.meta.com/vr/policy/developer-verification/), 6 August 2026).
- [ ] **Organisation, and an ID check.** You create an organisation, which can be just you, and show a passport,
      driving licence or ID card to Meta's partner, Persona. "Typically" minutes. Your name and date of birth in
      Meta's Accounts Center must match the document
      ([how](https://developers.meta.com/vr/resources/publish-organization-verification-admin/), 9 December 2026).
      Without it nothing is published.
- [ ] **What name is shown.** The listing has a "publisher name". Choose one you are happy to see in public.
- [ ] **The distribution agreement**, which only you can sign.
- [ ] **The signing key.** Made once while packaging. Every update for ever needs the same one. Keep the file and
      its passwords in a password manager, **never in this repository**.
- [ ] **The package's name**, such as `io.github.keeganbrown.whiteout`. It can never change.
- [ ] **Age rating** (IARC questionnaire, free, answers at once) and **age group**.
      [Suggested answers below](#ages).

### Before packaging

1. **Done: go straight into VR when opened as an app.** Meta: an immersive app opens "without a 2D landing
   page", so the page must call `requestSession` as soon as it has loaded, and only when
   `window.getDigitalGoodsService` exists, which is how a page knows it is in such an app. `src/main.ts` does
   so. It was tested with a stand-in: **try it in the real package**, and listen that there is sound, which
   browsers may hold back until the first pull of a trigger.
2. **Proof that site and app belong together.** The app will not start unless
   `https://keeganbrown.github.io/.well-known/assetlinks.json` names it and its key. That is at the root of the
   address, **outside this repository's reach**: today nothing is there. Make a public repository called
   `keeganbrown.github.io`, with an empty file named `.nojekyll` (or GitHub leaves out folders that start with
   a dot) and the `assetlinks.json` that packaging generates. A domain of your own does away with this: the file
   then goes in `public/.well-known/` here.
3. **Done: hide the hands while Meta's menu is up** (above).

### Packaging

Needs Node, a headset in developer mode, and the site published with its manifest. In a folder **outside**
this repository:

```sh
npm install --global @meta-quest/bubblewrap-cli        # Meta tested version 1.24.1
bubblewrap init --manifest=https://keeganbrown.github.io/whiteout/manifest.webmanifest --metaquest
#   app mode: immersive     billing: no     package and key: your choice, for ever
#   in the generated app/build.gradle: targetSdk = 34
bubblewrap fingerprint add <the key's SHA-256>         # writes assetlinks.json: publish it
bubblewrap build                                       # app-release-signed.apk
adb install app-release-signed.apk                     # then open it from Unknown Sources
```

In `twa-manifest.json`, check that `horizonOSAppMode` is `immersive`, `startUrl` is `/whiteout/` and
`fullScopeUrl` is `https://keeganbrown.github.io/whiteout/`. Meta's
[own notes](https://github.com/meta-quest/agentic-tools/tree/main/skills/hz-store-pwa) say that games in a
sub-folder can need the last two set by hand.

Choose no platform features (no achievements, leaderboards or sign-in). An app without them needs no
[Data Use Checkup](https://developers.meta.com/vr/resources/publish-data-use/) (2 December 2026). One guide says
that it is always required: the dashboard will tell.

### The listing

- [ ] Name, descriptions, keywords: [below](#texts).
- [ ] Website: `https://keeganbrown.github.io/whiteout/`
- [ ] Privacy policy: `https://keeganbrown.github.io/whiteout/privacy.html`. Meta re-checks that it is up, and may
      remove an app after three failures ([Privacy.1](https://developers.meta.com/vr/resources/vrc-quest-privacy-1/),
      11 December 2026).
- [ ] Support: `https://github.com/keeganbrown/whiteout/issues`
- [ ] Category Games; genres [Platformer, then Adventure](https://developers.meta.com/vr/resources/publish-taxonomy-guidelines/).
      Not Shooter: Meta means that for defeating enemies. Single player. Touch controllers.
      Play area: standing, until sitting is proved. Internet: not required once installed and opened once; if
      the choice is only yes or no, say yes.
- [ ] Comfort: [Intense](#comfort).
- [ ] Pictures: [below](#pictures).
- [ ] Devices: every Quest you have tried it on. Also ticking "Future devices" sends the same package to Meta VR
      Glasses, where it asks for controllers.
- [ ] Submit at least two weeks before any date you have told anyone. Expect a first round of remarks.

If you want testers first, a build in the Alpha channel needs no review and takes up to 200 people.

**Being featured in the Store** is asked for separately, five working days ahead, through
[developer support](https://developers.meta.com/vr/contact/)
([how](https://developers.meta.com/vr/resources/engagement/), 15 December 2026). A big update is a good reason
to ask.

## 4. Meta Horizon Start, and its competitions

**What.** Meta's free programme for developers: a community, talks, some technical help, and the only way into
its competitions. You must be 18, in an eligible country, with a developer account in good standing.
[About](https://developers.meta.com/vr/resources/meta-start-developer-program/) (11 May 2026),
[apply](https://developers.meta.com/vr/programs/start/apply/) (behind a sign-in, so I have not seen the form or
the list of countries).

**The 2026 competition is over.** It ran from 24 September to 18 November 2026, had a million dollars in prizes
and a gaming track, listed the web among the ways to build, and allowed existing projects if substantially updated
([Meta](https://developers.meta.com/blog/meta-connect-2026-vr-start-developer-competition/)). It was
the second. No 2027 edition had been announced on 27 December 2026. **Its one hard rule would have
kept Whiteout out: every entry had to be fully playable with hands.**

- [ ] Apply once the game is on the new tab page: it is the best thing you could show them.

## 5. Not Meta, but with a date: The Polys

The yearly awards for immersive web work. "Nominate a project released in 2026", in stereoscopic 3D, with full
head tracking, preferably on Meta Quest. No fee is mentioned. [Form](https://thepolys.com/nominate/), read on
27 December 2026; it shows no deadline. A [third party](https://tanitxr.org/opportunities/) says 31 January
2027. It asks for your name, email and a headshot.

- [ ] Check the deadline, and decide whether you want your name and face shown.

## What I looked for and did not find

- A Meta directory of WebXR games other than the new tab page, or a newsletter or showcase that takes
  submissions from web developers.
- A fund for small WebXR games open today.
- Any rule against `github.io`. The opposite: Meta's
  [hosting page](https://developers.meta.com/vr/documentation/web/web-hosting/) (23 September 2026) names GitHub
  Pages first. It must be https and public, which it is.

## Meta VR Glasses: the one to think about

Meta's next headset comes in [spring 2027 at $1,299.99](https://www.meta.com/blog/meta-connect-2026-everything-we-announced/).
It is worked with eyes and hands, and
[has no controllers in the box](https://developers.meta.com/vr/essentials/bring-your-app-glasses/)
(24 November 2026). Whiteout needs a trigger, a grip and two sticks. In the Store, an app that needs controllers
stops at a dialog asking for them. On the web, players would press Enter VR and find themselves with no hands.
The new tab page is reviewed on "all currently supported" headsets, which will include these.

Hands could suit this game well: pinch to shoot, close a fist to climb, spread your arms to glide. Walking is
the hard part, as there are no sticks. It is weeks of work, and none of it has been started. Meta's guidance:
[WebXR hands](https://developers.meta.com/vr/documentation/web/webxr-hands/).

## Work for the game

Found while reading Meta's rules.

| What                                              | Why                                                            | How much is left                       |
| ------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------- |
| Hide the hands and gun while `App.isInterrupted`  | Required in the Store (Input.4), and polite anywhere           | **Done**, but try it on a headset      |
| Open straight into VR as an installed app         | Required for the Store                                         | **Done**, but try it in a real package |
| Say so when someone enters VR with no controllers | They would be stuck, which reviewers refuse (Functional.3)     | **Done**, but try it on a headset      |
| Narrow the view while moving, as a choice         | Reviewed for the new tab page; helps with the comfort question | **Done**, but try it on a headset      |
| Open a pause menu with the left menu button       | Recommended (Input.1)                                          | Medium                                 |
| A link to the privacy page from the title or menu | Meta wants it easy to find                                     | **Done**: top right of the title page  |
| Play with hands                                   | The Glasses, and any future competition                        | Weeks                                  |

## Texts

### Descriptions

Meta's own sources disagree on the limits: the [dashboard's page](https://developers.meta.com/vr/resources/publish-app-metadata/)
(15 December 2026) says 40, 500 and 1,500 characters for name, short and long description; Meta's
[notes for agents](https://github.com/meta-quest/agentic-tools/tree/main/skills/hz-store-submit) say 30, 150 and
4,000; the new tab form says 100 and 500. These fit the strictest.

**Name:** Whiteout

**The name is not free.** There is already a VR game called [Whiteout](https://eleanoretht.itch.io/whiteout),
about climbing a mountain in a snowstorm, made for Meta Quest headsets and on itch.io since April 2025.
There is also the well-known phone game Whiteout Survival. I found no "Whiteout" in the Meta Horizon Store, but could
not search it properly. Meta says that users "should never mistake your experience for another"
([metadata](https://developers.meta.com/vr/resources/publish-app-metadata/)). See the [open questions](#open-questions).

**Tagline:** Everything is white. You have paint.

**Short description** (88 characters):

> Everything is white. The way out is a black door. You have paint. Climb, glide, look up.

**Long description, for the new tab page** (454 characters):

> You are standing somewhere completely white. You can see one thing: a black door, far away and high up. You
> have a gun that shoots paint.
>
> Paint what is in front of you to find out what it is. Climb anything with your hands. Hold your arms out and
> glide. Watch the sky: pieces of the world keep falling out of it, and each casts a shadow exactly where it
> will land.
>
> Every world is new, and each door leads to a longer one. Free, with nothing to install.

**Long description, for the Store** (under 1,500 characters):

> You are standing somewhere completely white. You can see one thing: a black door, far away and high up. You
> have a gun that shoots paint.
>
> Paint what is in front of you to find out what it is. Steps, columns, arches and towers are all there already.
> You just cannot see them yet.
>
> Climb anything: reach out, grip and pull. Let go in the middle of a pull and you are thrown. Hold your arms out
> as you fall and you glide, twice as fast as you can run. Dip a hand to turn.
>
> Watch the sky. New pieces of the world keep falling out of it, faster, thicker and closer to you the further you
> get. You will hear them coming. Each casts a shadow exactly where it will land, and if the ground turns red,
> that is you.
>
> After about four minutes the sky runs out. That is not good news. Keep moving, and get to the door.
>
> Every world is generated from a number, and each door leads to a longer one. Fall, get landed on, or stay too
> long, and you are back where you started.
>
> This is an intense game: you move fast, fall far and look down from heights. If you are new to VR, start with
> short visits.
>
> For one player, with Touch controllers. Free. No accounts, no adverts, nothing to buy.

Add when it ships: "A narrower view while moving can be turned on in the menu, for those who prefer it."

**Keywords:** paint, climbing, gliding, exploration, parkour, platformer, minimalist, white, survival, procedural

### Comfort

**Intense.** Meta's [app policies](https://developers.meta.com/vr/policy/app-policies/#51-comfort-ratings)
(9 December 2026): intense experiences "usually incorporate first person camera motion, acceleration, or
significant camera movement and player motion". Whiteout has all of it: smooth walking and running, being thrown
off walls, long falls, fast gliding and heights. A wrong rating is a reason for refusal, and a mild one would be
unfair to people who get ill.

What helps, and can be said: turning is in steps of 30 degrees; the picture never shakes, rolls or zooms by
itself in VR; climbing moves exactly as far as your hand does. Coming: a narrower view while moving.

### Ages

These are suggestions. The answers are legal statements, and yours to make.

- **Age group:** Teens and Adults (13+). "Mixed Ages" obliges an app to ask Meta's
  [Get Age Category API](https://developers.meta.com/vr/policy/age-groups/) (28 October 2026) at every start, for no
  gain here. That page also says California's new age law starts on 1 January 2027 and that developers should ask a
  lawyer whether it applies to them.
- **IARC, as the game is today:** no people or animals, no blood, no injuries shown. The player can be crushed, fall
  or be caught in a blast; the view goes dark and they start again. The gun shoots only paint, at things. No
  strong language, sex, drugs, gambling, purchases, chat, user content or location. Do mention the red darts that
  burst: they are the only thing like an attack.

### Release notes

> **First release.** Endless white worlds to paint, climb and glide through. Falling skies. One door at a time.

### Photosensitivity

The game is mostly pure white and bright, and was made so that nothing large and red appears or vanishes in one
frame. It has not been tested with the tools that measure flashing, so do not claim that it is safe.

## Pictures

All are the real game: the covers are its title page without the menu, the screenshots its own picture in an
emulated Quest 3, neither retouched. `npm run pictures` makes them again. They are not part of the published
site, except the icons and `share.png`. Sizes are from Meta's
[asset guidelines](https://developers.meta.com/vr/resources/asset-guidelines/) (11 December 2026).

| Picture                                              | Size              | For                                                                                       |
| ---------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------- |
| `docs/store/cover-landscape.png`                     | 2560 × 1440       | The new tab page's banner; the Store's landscape cover                                    |
| `docs/store/cover-square.png`                        | 1440 × 1440       | Store                                                                                     |
| `docs/store/cover-portrait.png`                      | 1008 × 1440       | Store                                                                                     |
| `docs/store/hero.png`                                | 3000 × 900        | Store                                                                                     |
| `docs/store/mini-landscape.png`                      | 1080 × 360        | Store                                                                                     |
| `public/icons/icon-512.png`                          | 512 × 512         | Store icon. Meta's notes for agents ask for 1024: `scripts/pictures.ts` can draw any size |
| `docs/store/screenshot-1-paint.png` to `-5-door.png` | 2560 × 1440       | Store: exactly five, in this order                                                        |
| `docs/store/film.mp4`                                | 1920 × 1080, 16 s | Posts and messages. Too short to be a Store trailer                                       |
| `public/share.png`                                   | 1200 × 630        | Shown when the address is shared                                                          |

- [ ] **Take the five screenshots again on a headset** if you go to the Store. Meta's notes ask for "real on-device
      captures"; its guidelines only for "actual in-experience content". These are the second, and not strictly the
      first.
- [ ] **Trailer**, if you want one: 30 seconds to 2 minutes, H.264, at least 1080 lines, with sound, from the headset.
      The film here is silent.
- [ ] Look at the covers small, on a phone. White covers stand out in a Store full of dark ones, and may look
      empty on a white page. If the banner seems too quiet as a tile, `screenshot-1-paint.png` is the same size and
      shows the game at its best.
- The transparent logo and the 360° preview are optional and not made: the letters are partly unpainted, which only works
  on white.

## Open questions

1. **Keep the name?** Recommended: keep Whiteout for the new tab page, where a picture and a line of text stand beside
   it. Before the Store, search it from your headset, and if another Whiteout is there, choose a name that nobody else
   has. Changing it after people know the game is far harder.
2. **A domain of your own?** Recommended **if you mean to go to the Store, and then before sending any form**. It
   costs about the price of a lunch a year. The address is what Meta features, what players bookmark, and, in the
   Store, built into the package. It would also hold `assetlinks.json` without a second repository. GitHub keeps
   forwarding the old address, but players' settings stay behind with it. For the new tab page alone,
   `github.io` is fine. If you move, change the addresses in `index.html`, `public/privacy.html`,
   `e2e/site.spec.ts` and here; `id` in the manifest stays as it is.
3. **Submit now, or wait for hands?** Now. Hands are weeks away and may not work out, a refusal can be tried again,
   and what reviewers say is worth having. Look at it afresh when the Glasses arrive.
4. **Store as well?** Only once the new tab page has answered. The Store adds an ID check, a key to look after for
   ever, and Meta's review of the listing and policy from then on, for a game that already opens with one press.
5. **Publish many times a day while featured?** The tests are good, but they cannot feel a headset. Keep changes on
   a branch and release now and then.
6. **Support through GitHub issues?** Good enough to begin with. People need a GitHub account and what they write
   is public. If that puts players off, make an email address for the game alone.
7. **A licence for the code?** The repository has none, so nobody may reuse it, though all can read it. Meta does
   not ask. Decide it for its own sake.
