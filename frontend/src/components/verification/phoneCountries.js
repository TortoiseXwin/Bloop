// [ISO code, name, dial code] — the server parses with libphonenumber, so this only drives the picker.
export const PHONE_COUNTRIES = [
  ['IN', 'India', '+91'], ['US', 'United States', '+1'],
  ['AE', 'UAE', '+971'], ['SA', 'Saudi Arabia', '+966'],
  ['CA', 'Canada', '+1'], ['GB', 'United Kingdom', '+44'],
  ['SG', 'Singapore', '+65'], ['AU', 'Australia', '+61'],
  ['PK', 'Pakistan', '+92'], ['BD', 'Bangladesh', '+880'], ['LK', 'Sri Lanka', '+94'], ['NP', 'Nepal', '+977'],
  ['DE', 'Germany', '+49'], ['FR', 'France', '+33'],
];

export const flagEmoji = (code) => String.fromCodePoint(...[...code].map(c => 0x1f1e6 + c.charCodeAt(0) - 65));
