// Monetization seam. Everything ad-related goes through `ads`, so swapping
// the dev placeholder for a real network (AdinPlay, Google H5 Games Ads,
// CrazyGames SDK, Poki SDK) is a one-file change.

export interface AdProvider {
  readonly name: string;
  init(): Promise<void>;
  /** Fill a display slot (menu / death screen banner). */
  banner(slot: HTMLElement): void;
  /** Full-screen ad at a natural break (between matches). Never mid-fight. */
  interstitial(): Promise<void>;
  /** Opt-in rewarded video. Resolves true if the player earned the reward. */
  rewarded(): Promise<boolean>;
}

class DevAds implements AdProvider {
  readonly name = 'dev-placeholder';
  async init() {}
  banner(slot: HTMLElement) {
    slot.textContent = `Ad slot ${slot.dataset.size ?? ''} (dev placeholder)`;
  }
  async interstitial() {
    console.info('[ads] interstitial would play here');
  }
  async rewarded() {
    console.info('[ads] rewarded video would play here');
    return true;
  }
}

/** Premium (STRYKR+) status. TODO: read from the account/subscription API, not the client. */
export const premium = { active: false };

export const ads: AdProvider = new DevAds();

export function fillAdSlots() {
  document.querySelectorAll<HTMLElement>('.ad-slot').forEach((slot) => {
    if (premium.active) slot.classList.add('empty');
    else ads.banner(slot);
  });
}

export async function betweenMatches() {
  if (!premium.active) await ads.interstitial();
}
