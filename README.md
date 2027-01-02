<p align="center">
  <img src="android/res/drawable-xxxhdpi/banner.png" alt="Peter&amp;Arni TV: a black cat and a grey cat in front of blue shutters" width="640">
</p>

# Peter&Arni TV

An Android TV app for my two cats. Lizards, geckos, cockroaches and butterflies run and flutter across a whitewashed Mediterranean wall: dashing, freezing, turning and disappearing over the edges of the screen.

It works offline, makes quiet critter noises, and lets a human steer one of the critters with the TV remote.

![Four critters moving across the wall](docs/demo.webp)

## The critters

![Lizard, gecko, cockroach and butterfly](docs/critters.jpg)

| Critter | How it moves | Sculpt | TV model |
|---|---|---:|---:|
| **Lizard** (wall lizard) | Fast dashes, sudden stops, looks around | 1,896,728 triangles | 9,452 |
| **Gecko** (Moorish gecko) | Slower and sneakier, with long waits | 1,566,832 | 9,452 |
| **Cockroach** (American) | Short, jerky sprints; feelers search when it stops | 2,325,000 | 4,956 |
| **Butterfly** (swallowtail) | Flutters above the wall, sometimes lands | 2,347,376 | 5,620 |

## Using it on the TV

Press **OK** to open the menu.

![The menu on the TV](docs/menu.jpg)

| Button | In the menu | On the wall |
|---|---|---|
| **▲ ▼** | Choose a row | Steer your critter |
| **◀ ▶** | Change the amount (1-5; below 1 is off) | Steer your critter |
| **OK** | Switch on/off, or next option | Open the menu |
| **Back** | Close the menu | Leave the app |

- It starts with one lizard, one gecko and one butterfly. Settings are remembered.
- **Steer with remote** picks which critter you control. Tap for a small step, hold to sprint. Resting critters run away when you get close.
- **Speed** (Slow, Normal, Fast, Super fast) changes how fast critters move, but not how long they rest.
- **Sound** can be Off, Quiet, Normal or Loud.
- After 20 seconds without steering, your critter moves by itself again.
- The menu closes after 30 seconds, in case a paw opened it.

**Before the cats watch:** secure the TV so it can't tip over. Keep sessions to about 10-15 minutes and end with a treat or a toy they can actually catch.

## Run it on a PC

Needs [Node.js](https://nodejs.org). There is nothing to install or build.

```powershell
node serve.mjs
```

Open <http://localhost:5180>. The arrow keys, Enter and Escape stand in for the remote, and F or a click switches to full screen. Add `?debug` to the address to show the frame rate.

## Put it on a TV

Needs Android Studio, for its build tools, and `adb`.

1. Build the app:

   ```powershell
   powershell -ExecutionPolicy Bypass -File android\build.ps1
   ```

2. On the TV, unlock the developer options (press OK seven times on **Build** under **About**) and turn on USB or ADB debugging.
3. Connect, using your TV's IP address, and accept the prompt on the TV:

   ```powershell
   adb connect <tv-ip-address>:5555
   ```

4. Install:

   ```powershell
   adb install -r android\PeterArniTV.apk
   ```

Turn debugging off again afterwards. The app needs Android 9 or newer.

## How it works

```mermaid
flowchart LR
  A["Python scripts<br>blender/"] -->|Blender| B["Models and wall<br>app/assets/"]
  B --> C["Web page with three.js<br>app/"]
  C --> D["PC browser<br>serve.mjs"]
  C --> E["Android TV app<br>android/"]
```

### Detailed models on a small TV chip

A TV can't draw millions of triangles smoothly. Each animal is therefore sculpted in high detail, and that detail is **baked** into textures: one stores colour, the other (a *normal map*) stores which way each bump faces, so light still reacts to scales that aren't really there.

![From sculpt to TV model](docs/how-its-made.jpg)

The models aren't modelled by hand. They are described in Python, so changing a number and running the script again rebuilds the animal.

### Movement

- **The body follows the nose.** Each crawler records the path its nose takes, and the spine is laid along that path. That's why tails swing through corners naturally.
- **Feet stick.** A foot stays planted on the wall while the body moves over it, then swings to its next spot. The knees and elbows are calculated from there (*inverse kinematics*).
- **Stop and go.** Critters alternate between dashes, sneaking and freezing, because sudden movement after stillness is what triggers a cat's hunting instinct.
- **They avoid each other** by choosing free routes and turning away when something is right ahead.

### Sound

There are no sound files. `app/sounds.js` calculates short noises when the app starts: claw ticks, soft gecko pads, cockroach skitter and wing beats, plus calls such as the gecko's "tchak-tchak". Footsteps play when a foot actually lands, so they match the movement, and they come from the side of the screen where the critter is.

### Staying smooth

The app measures its own frame rate. If the TV can't keep up, it uses coarser shadows first and then draws fewer pixels. Changing the amounts resets it to full quality.

Measured on a Sony Bravia XH90 (KD-55XH9096) at 1080p:

| Critters | Frame rate | Picture |
|---:|---|---|
| 4 | 59-60 fps | Full sharpness |
| 12 | about 54 fps | Softer (drawn at 960 × 540) |

![Screenshot from the TV](docs/on-tv.jpg)

### Why an app around a web page?

The scene can be tried in a PC browser within seconds, and the Android part stays at one small Java file. It shows the page full screen, passes on the remote's buttons and never goes online.

## Project structure

| Path | What it is |
|---|---|
| `app/` | The scene itself. Start with `main.js` |
| `app/crawler.js` | Lizard, gecko and cockroach. Speeds and pauses are at the top |
| `app/butterfly.js` | The butterfly, with its own settings at the top |
| `app/menu.js` | The menu and saved settings |
| `app/sounds.js` | The critter sounds and their loudness |
| `app/lib/` | [three.js](https://threejs.org) r188 (MIT licence), included so it works offline |
| `blender/` | Scripts that build the models and the wall |
| `android/` | The Android TV wrapper, its images and the build script |
| `assets/` | Original artwork for the tile and icon |
| `docs/` | Images for this README |

## Tuning it to your cats

Values like `dashSpeed: [3.5, 8]` are ranges, and a random number between the two is picked each time. Refresh the browser to see a change.

| What the cat does | What to try |
|---|---|
| Loses track of dashes | Set Speed to Slow, lower `dashSpeed` or shorten `dashLength` |
| Gets bored while it sits still | Shorten `pause` |
| Pounces but is always too late | Lengthen `pause` |
| Stares but doesn't move | Raise `creepChance`, for more sneaking before a dash |

## Rebuilding the models

Needs Blender 5.3. Only necessary after changing a script in `blender/`. Run from the project folder:

```powershell
$blender = "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe"
& $blender --background --factory-startup --python blender/build_reptiles.py -- lizard
& $blender --background --factory-startup --python blender/build_reptiles.py -- gecko
& $blender --background --factory-startup --python blender/build_cockroach.py
& $blender --background --factory-startup --python blender/build_butterfly.py
& $blender --background --factory-startup --python blender/build_wall.py
```

Each animal script also saves a `.blend` file with the full sculpt, to open in Blender. These are 30-50 MB each, so they aren't stored in this repository.

After replacing the artwork in `assets/`, run `android/make_images.py` the same way to create the tile and icon.

## Next

- [ ] Tune speed, size and pauses to Peter and Arni
- [ ] Add multiple selectable backgrounds
