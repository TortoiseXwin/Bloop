const MAX_LENGTH = 500;

// Matched on word boundaries so "grape" or "bombay" never trip "rape" / "bomb".
const BLOCKED = [
  'fuck', 'fucking', 'fucker', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'pussy', 'whore', 'slut',
  'nigger', 'nigga', 'faggot', 'retard', 'spic', 'chink', 'wetback', 'kike', 'gook',
  'rape', 'raped', 'raping', 'rapist', 'pedo', 'pedophile', 'molest', 'terrorist', 'bomb', 'kill yourself',
  'kys', 'go die',
  // Hindi / Hinglish
  'madarchod', 'behenchod', 'bhenchod', 'bhosdike', 'bhosdi', 'chutiya', 'chutiye', 'gandu', 'randi', 'harami', 'haramkhor',
];

const esc = (w) => w.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&').replace(/ /g, '\\s+');
const RE = new RegExp(`\\b(?:${BLOCKED.map(esc).join('|')})\\b`, 'i');

// Undo common obfuscation (sh1t, f@ck, $nit) before a second pass.
const deleat = (t) => t.toLowerCase().replace(/[@4]/g, 'a').replace(/[0]/g, 'o').replace(/[1!i]/g, 'i').replace(/3/g, 'e').replace(/[$5]/g, 's');

// Fold full-width / compatibility forms to plain ASCII and drop zero-width characters so
// "ｆｕｃｋ" or "F\u200Buck" can't slip past the word and contact-info checks.
const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const canonical = (t) => t.normalize('NFKC').replace(ZERO_WIDTH_RE, '');

function moderateMessage(text) {
  if (!text || typeof text !== 'string') return { flagged: false, reason: null };
  if (text.length > MAX_LENGTH) return { flagged: true, reason: 'Message exceeds maximum length' };
  const clean = canonical(text);
  if (RE.test(text) || RE.test(clean) || RE.test(deleat(clean))) return { flagged: true, reason: 'Inappropriate content detected' };
  return { flagged: false, reason: null };
}

// Off-platform contact leakage: phone numbers, links, @handles and chat-app names.
const PHONE_RE = /(?:\+?\d[\s().-]{0,2}){10}/;
const LINK_RE = /(?:https?:\/\/|www\.)[^\s]+|[a-z0-9-]+\.(?:com|in|net|org|io|me|co|ly|gl)\b[^\s]*/i;
const HANDLE_RE = /(?:^|\s)@[a-z0-9_.]{3,}/i;
const APP_RE = /\b(?:whats?o?app|watsapp|telegram|snap(?:chat)?|insta(?:gram)?|signal|s+app|paytm|phonepe|gpay|google\s?pay)\b/i;

function detectContactInfo(text) {
  if (!text || typeof text !== 'string') return null;
  const t = canonical(text);
  if (PHONE_RE.test(t)) return 'phone';
  if (LINK_RE.test(t)) return 'link';
  if (HANDLE_RE.test(t)) return 'handle';
  if (APP_RE.test(t)) return 'app';
  return null;
}

module.exports = { moderateMessage, detectContactInfo };
