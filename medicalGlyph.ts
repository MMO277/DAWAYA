// Maps a decorative medical glyph to a name in the app icon set.
// Data files may still carry an emoji in an `icon` field; render sites pass it through here.
import type { IconName } from './Icon';
const MAP: Record<string, IconName> = {
  '🫀': 'heart', '❤': 'heart', '❤️': 'heart', '💓': 'heart', '💗': 'heart', '🩷': 'heart',
  '🫁': 'lungs', '🌬': 'lungs', '💨': 'lungs',
  '🦴': 'bone', '🫘': 'activity',  '🩺': 'stethoscope', '🧠': 'brain', '🦷': 'tooth',
  '👁': 'eye', '👀': 'eye', '👂': 'ear', '👃': 'ear', '🦠': 'bacteria', '🧫': 'bacteria',
  '🦋': 'cell', '🧬': 'cell', '⚗': 'flaskConical', '🧪': 'flaskConical', '🔬': 'flaskConical',
  '💊': 'pill', '💉': 'syringe', '🩸': 'activity', '🌡': 'thermometer', '🥣': 'pill',
  '🌸': 'heartPulse', '🌱': 'heartPulse', '💧': 'activity', '🔥': 'activity', '🌪': 'activity',
  '⚡': 'activity', '🚫': 'ban', '🛡': 'shieldCheck', '🔍': 'search', '📏': 'fileText',
  '🗣': 'messageCircle', '🦺': 'shieldCheck', '⚕': 'stethoscope', '🏥': 'hospital',
  '💬': 'messageCircle', '📋': 'clipboardList', '⚠': 'triangleAlert', '✅': 'circleCheck',
  '✓': 'check', '🍼': 'baby', '👶': 'baby', '✈': 'activity', '🧳': 'package',
};
const VALID = new Set(['heart','lungs','bone','brain','tooth','ear',
'skin','stomach','kidney','droplet','bacteria','virus','cell','eye','pill','syringe','stethoscope','thermometer','activity','baby',
'hospital','shieldCheck','flaskConical','ban','search','fileText','messageCircle','clipboardList',
'triangleAlert','circleCheck','check','package','clock','calendar','users','star','sparkles','scanLine']);

const DROPPED = new Set(['liver', 'intestine']);
export function glyphName(value?: string | null): IconName {
  if (!value) return 'sparkles';
  const v = value.trim();
  if (VALID.has(v)) return DROPPED.has(v) ? 'sparkles' : (v as IconName);
  const first = Array.from(v)[0] || '';
  if (MAP[first]) return MAP[first];
  const hit = Object.keys(MAP).find((k) => v.startsWith(k));
  const out = hit ? MAP[hit] : 'sparkles';
  return DROPPED.has(out) ? 'sparkles' : out;
}
