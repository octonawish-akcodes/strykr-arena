// In-game sponsorship: campaign config (sponsors.json, hot-reloaded), viewable
// impression collection from clients, and stats for the sponsor dashboard.
//
// Measurement follows the spirit of the IAB intrinsic in-game ad guidelines:
// an impression = ad face >= 50% on screen, unoccluded, >= 1.5% of the viewport,
// for >= 1 continuous second. Clients measure; the server caps what it accepts.

import { readFileSync, watchFile, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ALL_AD_SLOTS as AD_SLOTS, type AdFormat } from '../shared/map.ts';

export interface Campaign {
  id: string;
  advertiser: string;
  creatives: Partial<Record<AdFormat, string>>; // URL or /sponsors/... path per format
  weight?: number; // share of rotation
  slots?: string[] | '*'; // which billboard slots it may appear on
  start?: string | null; // ISO date
  end?: string | null;
  clickUrl?: string; // shown in the menu "Our sponsors" list
}

interface SponsorConfig { rotationSeconds: number; campaigns: Campaign[] }

const CONFIG_PATH = fileURLToPath(new URL('../sponsors.json', import.meta.url));
const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));
const STATS_PATH = DATA_DIR + 'sponsor-stats.json';

let config: SponsorConfig = { rotationSeconds: 15, campaigns: [] };

function load() {
  try {
    config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
    console.log(`sponsors: ${config.campaigns.length} campaigns loaded`);
  } catch (e) {
    console.warn('sponsors: could not read sponsors.json —', (e as Error).message);
  }
}
load();
watchFile(CONFIG_PATH, { interval: 2000 }, load);

export function activeCampaigns() {
  const now = Date.now();
  return {
    rotationSeconds: config.rotationSeconds,
    campaigns: config.campaigns.filter((c) =>
      (!c.start || Date.parse(c.start) <= now) && (!c.end || Date.parse(c.end) >= now)),
  };
}

// ---------------------------------------------------------------- stats

interface SlotStats { impressions: number; viewMs: number }
interface CampaignStats { impressions: number; viewMs: number; slots: Record<string, SlotStats> }
let stats: Record<string, CampaignStats> = {};
try { if (existsSync(STATS_PATH)) stats = JSON.parse(readFileSync(STATS_PATH, 'utf8')); } catch { stats = {}; }

let dirty = false;
setInterval(() => {
  if (!dirty) return;
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(STATS_PATH, JSON.stringify(stats, null, 2));
  dirty = false;
}, 30_000).unref();

const validSlots = new Set(AD_SLOTS.map((s) => s.id));
const lastReport = new Map<string, number>(); // per client key, for rate limiting

export interface ImpressionReport { c: string; s: string; i: number; ms: number }

/**
 * Accept a batch from one client. Caps: at most 1 impression per slot per 1 s of
 * wall-clock since that client's last report, and view time <= elapsed time.
 */
export function recordImpressions(clientKey: string, batch: unknown): number {
  if (!Array.isArray(batch)) return 0;
  const now = Date.now();
  const since = Math.min(60_000, now - (lastReport.get(clientKey) ?? now - 15_000));
  lastReport.set(clientKey, now);
  const maxImps = Math.max(1, Math.floor(since / 1000));
  const known = new Set(config.campaigns.map((c) => c.id));
  let accepted = 0;
  for (const raw of batch.slice(0, 64) as ImpressionReport[]) {
    if (!raw || typeof raw !== 'object') continue;
    const { c, s } = raw;
    if (typeof c !== 'string' || typeof s !== 'string' || !known.has(c) || !validSlots.has(s)) continue;
    const imps = Math.max(0, Math.min(maxImps, Math.floor(Number(raw.i) || 0)));
    const ms = Math.max(0, Math.min(since, Math.floor(Number(raw.ms) || 0)));
    if (!imps && !ms) continue;
    const cs = (stats[c] ??= { impressions: 0, viewMs: 0, slots: {} });
    const ss = (cs.slots[s] ??= { impressions: 0, viewMs: 0 });
    cs.impressions += imps; cs.viewMs += ms;
    ss.impressions += imps; ss.viewMs += ms;
    accepted += imps;
    dirty = true;
  }
  return accepted;
}

export function sponsorStats() {
  return {
    generatedAt: new Date().toISOString(),
    slots: AD_SLOTS.map((s) => ({ id: s.id, format: s.format })),
    campaigns: config.campaigns.map((c) => ({
      id: c.id, advertiser: c.advertiser, start: c.start ?? null, end: c.end ?? null,
      ...(stats[c.id] ?? { impressions: 0, viewMs: 0, slots: {} }),
    })),
  };
}
