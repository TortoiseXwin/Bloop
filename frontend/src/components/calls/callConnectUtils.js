import { parseISO, isToday, isYesterday, format } from 'date-fns';

export const EARNER_GENDERS = new Set(['female', 'woman']);
export const isEarnerUser = (u) => EARNER_GENDERS.has((u?.gender || '').toLowerCase());

export function formatDateHeader(dateStr) {
  const d = parseISO(dateStr);
  if (isToday(d)) return 'Today';
  if (isYesterday(d)) return 'Yesterday';
  return format(d, 'MMMM d, yyyy');
}

export function groupByDate(calls) {
  const groups = {};
  calls.forEach(call => {
    const key = call.endedAtDate || (call.endedAt || call.startedAt || '').slice(0, 10) || 'unknown';
    if (!groups[key]) groups[key] = [];
    groups[key].push(call);
  });
  return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0]));
}

export function statusColor(status) {
  if (status === 'online') return '#22c55e';
  if (status === 'busy') return '#f59e0b';
  return '#9ca3af';
}

export function statusLabel(status) {
  if (status === 'online') return 'Online';
  if (status === 'busy') return 'Busy';
  return 'Offline';
}

export const MODE_META = {
  audio: { label: 'Audio Call', grad: 'linear-gradient(135deg, #3b82f6, #2563eb)', color: '#3b82f6' },
  video: { label: 'Video Call', grad: 'linear-gradient(135deg, #8b5cf6, #7c3aed)', color: '#8b5cf6' },
  chat: { label: 'Chat', grad: 'linear-gradient(135deg, #10b981, #059669)', color: '#10b981' },
};

export function enabledModes(item) {
  const modes = [];
  if (item.audio_available) modes.push('audio');
  if (item.video_available) modes.push('video');
  if (item.chat_available) modes.push('chat');
  return modes;
}

export const FILTER_LANGUAGES = [
  'Assamese', 'Bengali', 'Bodo', 'Dogri', 'English', 'Gujarati', 'Hindi',
  'Kannada', 'Kashmiri', 'Konkani', 'Maithili', 'Malayalam', 'Manipuri',
  'Marathi', 'Nepali', 'Odia', 'Punjabi', 'Sanskrit', 'Santhali',
  'Sindhi', 'Tamil', 'Telugu', 'Urdu',
];

export const FILTER_CITIES = [
  'Agartala', 'Agra', 'Ahmedabad', 'Aizawl', 'Allahabad', 'Amritsar', 'Aurangabad',
  'Bengaluru', 'Bhopal', 'Bhubaneswar',
  'Chandigarh', 'Chennai', 'Coimbatore', 'Cuttack',
  'Daman', 'Dehradun', 'Delhi', 'Dhanbad', 'Dispur',
  'Faridabad',
  'Gandhinagar', 'Gangtok', 'Gurugram', 'Guwahati', 'Gwalior',
  'Hubballi', 'Hyderabad',
  'Imphal', 'Indore', 'Itanagar',
  'Jabalpur', 'Jaipur', 'Jammu', 'Jamshedpur', 'Jodhpur',
  'Kanpur', 'Kavaratti', 'Kochi', 'Kohima', 'Kolkata', 'Kota', 'Kozhikode',
  'Lucknow', 'Ludhiana',
  'Madurai', 'Mangaluru', 'Mumbai', 'Mysuru',
  'Nagpur', 'Nashik', 'Noida',
  'Panaji', 'Patna', 'Port Blair', 'Prayagraj', 'Puducherry', 'Pune',
  'Raipur', 'Rajkot', 'Ranchi',
  'Shillong', 'Shimla', 'Silvassa', 'Srinagar', 'Surat',
  'Thane', 'Thiruvananthapuram', 'Thrissur', 'Tiruppur',
  'Udaipur',
  'Vadodara', 'Varanasi', 'Vijayawada', 'Visakhapatnam',
];

export const EP_LANGUAGES = ['Any', ...FILTER_LANGUAGES];
export const EP_CITIES = ['Anywhere', ...FILTER_CITIES];
