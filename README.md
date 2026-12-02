# Walk into my drawings

Three oil-pastel drawings I made as a kid, rebuilt as small 3D worlds you can walk around in the browser.

| World | What's there |
| --- | --- |
| **Palm Dusk** | A grove of bending palms under a blue-to-crimson sky, a beach, a rope swing over the sea |
| **The Moon Watcher** | A snowy peak above a sea of clouds; walk out along the beam and sit beside the figure while shooting stars fall |
| **Owl Moon** | A twisted tree across a huge pink moon; hoot to the owl and find the moon in the pond |

Each world starts from the exact view of the original drawing. Six glowing memories are hidden in each one.

## Controls

- **Desktop:** click to enter, WASD / arrows to walk, mouse to look, Shift to run, Space to jump, E to interact, R to return to the drawing's view, M to mute, Esc to pause.
- **Phone / tablet:** left thumb drags a floating joystick (push to the edge to run), right thumb drags to look, on-screen buttons for jump and interact.

## Stack

- [Astro](https://astro.build) for static pages and image optimisation; each world is a code-split chunk loaded only on its page.
- [Three.js](https://threejs.org) with custom unlit shaders: pastel skies with stroke noise, distance fog that fades into the sky behind each object, instanced palms and grass, and a final "paper" pass that roughens edges and adds paper tooth.
- Ambient sound is synthesised with the Web Audio API, so there are no audio files.
- Resolution adapts at runtime to keep frame times smooth on slower phones. Add `?q=low` to force the low-quality path, or `?debug` to see the frame rate.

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
  engine/            renderer loop, input, player, materials, paper pass, audio
  worlds/            one module per drawing
  pages/             gallery and /world/[slug]
```

To swap in cleaner photos of the drawings, replace the files in `src/assets/art/` with the same names.
