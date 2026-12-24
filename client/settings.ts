// Player settings, persisted in localStorage (safe in private mode).

export interface Settings {
  fov: number;
  sens: number;
  adsSens: number;
  crosshairColor: string;
  crosshairGap: number;
  quality: 'low' | 'medium' | 'high' | 'ultra';
  volume: number;
  showFps: boolean;
  showChat: boolean;
}

export const DEFAULTS: Settings = {
  fov: 95, sens: 1, adsSens: 1, crosshairColor: '#ffd400', crosshairGap: 5, quality: 'high', volume: 0.6, showFps: true, showChat: true,
};

const KEY = 'strykr.settings';

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
}
