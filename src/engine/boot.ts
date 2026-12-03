import type { WorldFactory } from './types';
import { getStyle, saveStyle, type Style } from './style';

const loaders: Record<string, () => Promise<{ default: WorldFactory }>> = {
  'palm-dusk': () => import('../worlds/palmDusk'),
  'moon-watcher': () => import('../worlds/moonWatcher'),
  'owl-moon': () => import('../worlds/owlMoon'),
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

function webglOK() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export async function boot() {
  const root = $('world-root');
  const slug = root.dataset.world!;
  const enter = $<HTMLButtonElement>('enter');
  const status = $('status');
  const start = $('start');
  const done = $('done');
  const params = new URLSearchParams(location.search);
  const shot = params.has('shot');
  // the drawing itself, framed exactly like the camera's opening view, dissolves into the world
  const veil = $('veil');
  const veilDebug = params.get('veil');
  const showVeil = (delay: number, dur: number) => {
    veil.style.transition = 'none';
    veil.classList.remove('gone');
    void veil.offsetWidth;
    veil.style.transition = `opacity ${dur}s ease ${delay}s`;
    veil.classList.add('gone');
  };
  if (veilDebug) veil.style.opacity = veilDebug;
  else if (shot || params.has('clean')) veil.classList.add('gone');
  if (params.has('clean')) document.body.classList.add('clean');
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (isTouch) document.body.classList.add('is-touch');

  if (!webglOK()) {
    enter.textContent = 'Not supported';
    status.textContent = 'This world needs WebGL. Try a recent version of Chrome, Safari, Firefox or Edge.';
    return;
  }

  status.textContent = 'Drawing the world';
  let style: Style = getStyle();
  let factory: WorldFactory;
  let rt: import('./runtime').Runtime;
  try {
    const [{ Runtime }, mod] = await Promise.all([import('./runtime'), loaders[slug]()]);
    await frame();
    rt = new Runtime({
      stage: $('stage'),
      canvas: $<HTMLCanvasElement>('c'),
      joyBase: $('joy-base'),
      joyKnob: $('joy-knob'),
      onCount(found, total) {
        $('count-text').textContent = `${found} / ${total}`;
        const c = $('count');
        c.classList.remove('bump');
        void c.offsetWidth;
        if (found > 0) c.classList.add('bump');
      },
      onPrompt(label, seated) {
        const p = $('prompt');
        const act = $<HTMLButtonElement>('btn-act');
        if (label) {
          $('prompt-text').textContent = label;
          p.hidden = false;
          act.textContent = label;
          act.hidden = false;
        } else {
          p.hidden = true;
          act.hidden = true;
        }
        void seated;
      },
      onComplete() {
        if (!isTouch) document.exitPointerLock?.();
        rt.entered = false;
        rt.input.enabled = false;
        rt.input.release();
        done.classList.remove('hide');
        done.setAttribute('aria-hidden', 'false');
        $('keep').focus();
      },
      onPause() {
        document.body.classList.remove('playing');
        if (!done.classList.contains('hide')) return;
        enter.textContent = 'Continue';
        status.textContent = '';
        start.classList.remove('hide');
      },
      onPhotoFit(k) {
        veil.style.setProperty('--veil-k', String(1 / k));
      },
      onRecenter() {
        if (rt.entered) showVeil(0.35, 1.3);
      },
      onFps(fps, dpr) {
        if (params.has('debug')) status.textContent = `${fps.toFixed(0)} fps @ ${dpr.toFixed(2)}x`;
      },
    });
    factory = mod.default;
    const vimg = veil.querySelector('img')!;
    rt.photoAspect = vimg.width / vimg.height;
    rt.resize();
    rt.build(factory, style);
    const at = params.get('at');
    if (at) {
      const [x, z, yaw, pitch, fov] = at.split(',').map(Number);
      Object.assign(rt.world.spawn, { x, z, yaw: yaw ?? 0, pitch: pitch ?? 0 });
      if (fov) rt.world.spawn.fov = fov;
      else if (!params.has('veil')) delete rt.world.spawn.fov;
      rt.player.reset();
      rt.resize();
    }
    rt.start();
    if (shot || params.has('debug')) (window as any).__rt = rt;
  } catch (err) {
    console.error(err);
    enter.textContent = 'Something went wrong';
    status.textContent = 'The world failed to load. Reload the page to try again.';
    return;
  }

  // sound preference
  let muted = false;
  try {
    muted = localStorage.getItem('pw-muted') === '1';
  } catch {}
  const muteBtn = $<HTMLButtonElement>('mute');
  const paintMute = () => {
    muteBtn.setAttribute('aria-pressed', String(rt.audio.muted));
    muteBtn.setAttribute('aria-label', rt.audio.muted ? 'Unmute sound' : 'Mute sound');
    (muteBtn.querySelector('.on') as SVGElement).toggleAttribute('hidden', rt.audio.muted);
    (muteBtn.querySelector('.off') as SVGElement).toggleAttribute('hidden', !rt.audio.muted);
  };
  rt.audio.setMuted(muted);
  paintMute();
  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    rt.toggleMute();
    paintMute();
  });
  rt.input.onMute = () => {
    rt.toggleMute();
    paintMute();
  };

  // style toggle: every [data-style-choice] button on the page stays in sync
  const choices = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-style-choice]'));
  const paintStyle = () => {
    document.documentElement.dataset.style = style;
    for (const b of choices) b.setAttribute('aria-pressed', String(b.dataset.styleChoice === style));
  };
  let switching = false;
  const switchStyle = async (next: Style) => {
    if (next === style || switching) return;
    switching = true;
    style = next;
    saveStyle(next);
    paintStyle();
    const curtain = $('curtain');
    curtain.classList.add('on');
    await new Promise((r) => setTimeout(r, 280));
    try {
      rt.rebuild(factory, next);
    } catch (err) {
      console.error(err);
    }
    await frame();
    await frame();
    curtain.classList.remove('on');
    switching = false;
  };
  paintStyle();
  for (const b of choices) {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      switchStyle(b.dataset.styleChoice as Style);
    });
  }
  rt.input.onStyle = () => switchStyle(style === 'anime' ? 'pastel' : 'anime');

  $('recenter').addEventListener('click', (e) => {
    e.stopPropagation();
    rt.recenter();
  });

  // touch buttons
  const press = (el: HTMLElement, fn: () => void) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    });
  };
  press($('btn-jump'), () => rt.input.pressJump());
  press($('btn-act'), () => rt.input.pressInteract());

  let hinted = false;
  let firstEnter = true;
  const go = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    if (firstEnter) {
      firstEnter = false;
      if (!veilDebug) showVeil(0.55, 1.7);
    }
    start.classList.add('hide');
    document.body.classList.add('playing');
    rt.enter();
    if (isTouch) {
      const el = document.documentElement as any;
      if (!document.fullscreenElement && el.requestFullscreen) {
        el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
      }
      if (!hinted) {
        hinted = true;
        setTimeout(() => {
          $('hint-l').classList.add('gone');
          $('hint-r').classList.add('gone');
        }, 4500);
      }
    }
  };

  enter.disabled = false;
  enter.textContent = 'Step inside';
  status.textContent = isTouch ? 'Best in landscape with sound on.' : 'Best with sound on. Press Esc to pause.';
  enter.addEventListener('click', go);
  // clicking the world while paused also resumes on desktop
  $('stage').addEventListener('click', () => {
    if (!rt.entered && start.classList.contains('hide') && done.classList.contains('hide')) go();
  });

  $('keep').addEventListener('click', () => {
    done.classList.add('hide');
    done.setAttribute('aria-hidden', 'true');
    go();
  });

  if (shot) {
    start.classList.add('hide');
    rt.entered = true;
    rt.input.enabled = true;
  }
}
