# Walk into my drawings

Three oil-pastel drawings I made as a kid, rebuilt as small 3D worlds you can walk around in the browser.

**Live:** https://pastel-worlds-five.vercel.app

![Owl Moon in anime style](docs/screenshots/owl-moon-anime.jpg)

| World | What's there |
| --- | --- |
| **Palm Dusk** | A grove of bending palms under a blue-to-crimson sky, a beach with crabs and driftwood, dolphins offshore, a rope swing over the sea |
| **The Moon Watcher** | A snowy peak above a sea of clouds with pines, a fox and hares; walk out along the beam and sit beside the figure while shooting stars fall |
| **Owl Moon** | A twisted tree across a huge pink moon with bats, deer, rabbits, glowing mushrooms and a lily pond; hoot to the owl and find the moon in the pond |

Each world starts from the exact view of the original drawing. Six glowing memories are hidden in each one.

## Two art styles

Every world can be drawn two ways, switched live with the Pastel / Anime toggle (or **T**) without losing your place:

- **Pastel** stays close to the original drawings: crayon-stroke skies, flat silhouettes, paper grain and wobbly edges.
- **Anime** is a painted-background look: smooth gradients, lit clouds, textured moons, rim-lit silhouettes, cel-shaded animals, surf foam, snow sparkle and bloom.

### Anime screenshots

| | |
| --- | --- |
| ![Palm Dusk grove, anime](docs/screenshots/palm-dusk-anime.jpg) | ![Palm Dusk beach and swing, anime](docs/screenshots/palm-dusk-beach-anime.jpg) |
| ![The Moon Watcher, anime](docs/screenshots/moon-watcher-anime.jpg) | ![Pines and a fox on the mountaintop, anime](docs/screenshots/moon-watcher-pines-anime.jpg) |
| ![Owl Moon, anime](docs/screenshots/owl-moon-anime.jpg) | ![The lily pond in Owl Moon, anime](docs/screenshots/owl-moon-pond-anime.jpg) |

For comparison, Palm Dusk in the pastel style:

![Palm Dusk, pastel](docs/screenshots/palm-dusk-pastel.jpg)

## Controls

- **Desktop:** click to enter, WASD / arrows to walk, mouse to look, Shift to run, Space to jump, E to interact, T to switch style, R to return to the drawing's view, M to mute, Esc to pause.
- **Phone / tablet:** left thumb drags a floating joystick (push to the edge to run), right thumb drags to look, on-screen buttons for jump and interact.

## Stack

- [Astro](https://astro.build) for static pages and image optimisation; each world is a code-split chunk loaded only on its page.
- [Three.js](https://threejs.org) with custom unlit shaders: skies, distance fog that fades into the sky behind each object, instanced palms, pines, grass and flowers, and two final passes: a "paper" pass for pastel, a two-level bloom and grade for anime.
- Animals are built from primitives and baked per material to keep draw calls low (roughly 40 to 70 per frame).
- Ambient sound is synthesised with the Web Audio API, so there are no audio files.
- Resolution adapts at runtime to keep frame times smooth on slower phones.

URL options: `?style=anime` or `?style=pastel`, `?q=low` for the low-quality path, `?debug` for the frame rate, `?clean` to hide the interface for screenshots.

## Develop

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # static output in dist/
```

## Project layout

```
src/
  assets/art/        the original drawings (cropped photos)
  data/worlds.ts     titles and copy for each world
  engine/            renderer loop, input, player, materials, post passes, audio, style switch
  worlds/            one module per drawing, plus shared flora and fauna
  pages/             gallery and /world/[slug]
docs/screenshots/    README images
```

To swap in cleaner photos of the drawings, replace the files in `src/assets/art/` with the same names.
