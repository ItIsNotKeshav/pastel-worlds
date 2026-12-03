export type Style = 'pastel' | 'anime';

const KEY = 'pw-style';

/** URL ?style= wins, then the saved choice, then pastel. */
export function getStyle(): Style {
  try {
    const q = new URLSearchParams(location.search).get('style');
    if (q === 'anime' || q === 'pastel') return q;
    const s = localStorage.getItem(KEY);
    if (s === 'anime' || s === 'pastel') return s;
  } catch {}
  return 'pastel';
}

export function saveStyle(s: Style) {
  try {
    localStorage.setItem(KEY, s);
  } catch {}
}
