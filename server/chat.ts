// Chat moderation: sanitising, rate limiting and a basic profanity mask.
// For a real launch, add a moderation API / human reports on top of this.

const BLOCKED = [
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'bastard', 'slut', 'whore', 'asshole',
  'nigger', 'nigga', 'faggot', 'retard', 'kys',
];
// Tolerate common evasions: repeated letters, spaces/dots between letters, leetspeak
const LEET: Record<string, string> = { a: '[a@4]', e: '[e3]', i: '[i1!|]', o: '[o0]', s: '[s$5]', t: '[t7]', g: '[g9]' };
const PATTERNS = BLOCKED.map((w) => new RegExp(
  w.split('').map((c) => `${LEET[c] ?? c}+`).join('[\\s._-]*'), 'gi'));

export function cleanChat(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let t = raw.normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮]/g, '').trim().slice(0, 120);
  if (!t) return null;
  for (const re of PATTERNS) t = t.replace(re, (m) => '*'.repeat(m.length));
  // No links (phishing / spam)
  t = t.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link removed]');
  return t;
}

// Stricter check for names / clan tags: short strings, so look for substrings after
// undoing common letter swaps. (A few false positives on names are an acceptable trade.)
const NAME_BLOCK = [
  'fuk', 'fuck', 'fck', 'fuq', 'phuk', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'porn', 'sex', 'nazi',
  'hitler', 'kkk', 'rape', 'slut', 'whore', 'nigg', 'fag', 'retard', 'tits', 'penis', 'vagina', 'kys', 'isis', 'wtf', 'stfu',
];
export function isBadName(s: string): boolean {
  const n = s.toLowerCase()
    .replace(/[@4]/g, 'a').replace(/3/g, 'e').replace(/[1!|]/g, 'i').replace(/0/g, 'o')
    .replace(/[$5]/g, 's').replace(/7/g, 't').replace(/9/g, 'g').replace(/[^a-z]/g, '');
  return NAME_BLOCK.some((w) => n.includes(w));
}

/** Token bucket: 3 messages burst, then one every 1.5 s. */
export class ChatLimiter {
  private tokens = 3;
  private last = Date.now();
  allow(): boolean {
    const now = Date.now();
    this.tokens = Math.min(3, this.tokens + (now - this.last) / 1500);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
