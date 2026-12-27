# Whiteout

You are standing somewhere completely white. You can see one thing: a black door, far away and high
up. You have a gun that shoots paint.

Paint what is in front of you to find out what it is. Climb anything. Hold your arms out and glide.
Do not get too attached to the view: parts of the world sink away and others rise. They turn grey just
before they move, and it happens faster the further you get.
Every world is generated from a seed, and each door leads to a longer one. Fall off the world and you
are back at level 1.

## Play

```sh
npm install
npm run dev
```

Open the address it prints. To play the same world again, add `?seed=` and a number.

|             | On a screen                              | In VR                                                 |
| ----------- | ---------------------------------------- | ----------------------------------------------------- |
| Look        | Mouse                                    | Your head                                             |
| Shoot paint | Click                                    | Trigger (the gun moves to that hand)                  |
| Move        | W A S D                                  | Left stick                                            |
| Run         | Hold Shift                               | Click the left stick while moving                     |
| Turn        | Mouse                                    | Right stick                                           |
| Jump        | Space                                    | A or X                                                |
| Climb       | Hold right mouse or E, and use W A S D   | Grip near any surface, and pull                       |
| Glide       | Hold Space while falling, steer with A D | Hold your arms out while falling, dip a hand to steer |

### On a phone

With the phone on the same Wi-Fi as your computer, run `npm run dev:phone` and open the "Network"
address it prints. Hold the phone sideways. The controls are on the menu.

### On a headset

Headsets only allow VR on secure pages. With the headset on the same Wi-Fi as your computer:

```sh
npm run dev:quest
```

Open the `https://` "Network" address in the headset's browser, accept the certificate warning (it is
your own computer), and choose **Enter VR**.

## Develop

See [CLAUDE.md](CLAUDE.md) for commands, architecture, and how scripts and agents can play the game,
including in an emulated headset.
