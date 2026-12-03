import palmDusk from '../assets/art/palm-dusk.jpg';
import moonWatcher from '../assets/art/moon-watcher.jpg';
import owlMoon from '../assets/art/owl-moon.jpg';

export interface WorldMeta {
  slug: string;
  title: string;
  line: string;
  find: string;
  art: ImageMetadata;
  /** colour used for focus rings and the memory counter */
  accent: string;
  /** background shown while the world loads */
  loadBg: string;
}

export const worlds: WorldMeta[] = [
  {
    slug: 'palm-dusk',
    title: 'Palm Dusk',
    line: 'A grove of bending palms under a sky that runs from blue to crimson.',
    find: 'Walk down to the sea, watch for dolphins, ride the rope swing and gather six glowing memories.',
    art: palmDusk,
    accent: '#f2b33d',
    loadBg: '#2b4f9e',
  },
  {
    slug: 'moon-watcher',
    title: 'The Moon Watcher',
    line: 'Someone sits at the end of a long beam, watching shooting stars over a sea of clouds.',
    find: 'Walk out along the beam and sit beside them. A fox and some hares roam the snow, and six fallen stars are hidden there.',
    art: moonWatcher,
    accent: '#8fc4f0',
    loadBg: '#0b1630',
  },
  {
    slug: 'owl-moon',
    title: 'Owl Moon',
    line: 'An old twisted tree reaches across a huge pink moon. An owl keeps watch.',
    find: 'Say hello to the owl, find the moon in the pond, spot the deer and collect six moon drops.',
    art: owlMoon,
    accent: '#e29ad6',
    loadBg: '#2a1650',
  },
];
