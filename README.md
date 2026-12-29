# Paintfall

You are standing somewhere completely white. You can see one thing: a black door, far away and high
up. You have a gun that shoots paint.

Paint what is in front of you to find out what it is. Climb anything. Hold your arms out and glide.
Watch the sky: new pieces of the world keep falling out of it, faster, thicker and closer to you the
further you get. You will hear them coming. Each casts a shadow exactly where it will land, and if the
ground turns red, that is you. Gliding is twice as fast as running, so get up high when you can.

The sky runs out in the end, after about four minutes. That is not good news. What gathers there instead
turns red, one speck after another, and comes for you: round corners, through windows, and faster all the
time. Keep moving, dodge late, shoot them if you must, and get to the door.

Every world is generated from a seed, and each door leads to a longer one. Fall off the world, get
landed on, or stay too long, and you are back where you started.

## Play

**[Play it in your browser](https://keeganbrown.github.io/paintfall/)**, on a computer, a phone or a VR
headset. It is made for VR, and best there. In a headset, choose **Enter VR**. If moving in VR makes you ill, turn on **Comfort** first.
Once played, it also starts without a connection. It collects nothing about you: see the
[privacy policy](public/privacy.html).

To run it yourself:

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
| Climb       | Hold right mouse or E, and use W A S D   | Grip near any surface, and pull. Let go to be thrown  |
| Glide       | Hold Space while falling, steer with A D | Hold your arms out while falling, dip a hand to steer |

Opening your wings in the middle of a throw turns it into flight at once, wherever it was taking you.

### Running it yourself for a phone

With the phone on the same Wi-Fi as your computer, run `npm run dev:phone` and open the "Network"
address it prints. Hold the phone sideways. The controls are on the menu.

### Running it yourself for a headset

Headsets only allow VR on secure pages. With the headset on the same Wi-Fi as your computer:

```sh
npm run dev:quest
```

Open the `https://` "Network" address in the headset's browser, accept the certificate warning (it is
your own computer), and choose **Enter VR**.

## Develop

See [CLAUDE.md](CLAUDE.md) for commands, architecture, and how scripts and agents can play the game,
including in an emulated headset.
