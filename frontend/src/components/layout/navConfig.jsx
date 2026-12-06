import React from 'react';
import {
  Search,
  Users,
  Phone,
  Shuffle,
  ShieldCheck,
  Coins,
  Shield,
  Settings,
  FileText,
  User,
  Bell,
  Gift,
  CircleQuestionMark,
  MessageCircle,
  Inbox,
  UserPlus,
  LogOut,
  Sun,
  Moon,
  Video,
  LayoutGrid,
  Home,
  CalendarClock,
  Receipt,
} from 'lucide-react';

/* Shared navigation config
Single source of truth for primary/secondary destinations used by the
desktop Navbar, the mobile header drawer (SecondaryMenu) and the mobile
bottom bar's "More" sheet. Each icon is a size-accepting function that
renders a lucide-react component so it inherits surrounding text color. */

// Thin wrapper so every callsite stays identical: icons.calls(18)
const ic = (Component) => (s = 18) => <Component size={s} style={{ flexShrink: 0 }} />;

export const icons = {
  browse: ic(Search),
  strangers: ic(Users),
  calls: ic(Phone),
  random: ic(Shuffle),
  confessions: ic(ShieldCheck),
  coins: ic(Coins),
  safety: ic(Shield),
  settings: ic(Settings),
  blog: ic(FileText),
  profile: ic(User),
  bell: ic(Bell),
  gift: ic(Gift),
  help: ic(CircleQuestionMark),
  messages: ic(MessageCircle),
  inbox: ic(Inbox),
  userPlus: ic(UserPlus),
  logout: ic(LogOut),
  sun: ic(Sun),
  moon: ic(Moon),
  video: ic(Video),
  more: ic(LayoutGrid),
  home: ic(Home),
  history: ic(CalendarClock),
  transactions: ic(Receipt),
};

// Primary destinations desktop top-nav center + mobile drawer top group
export const PRIMARY_LINKS = [
  { path: '/home', labelKey: 'nav.home', icon: icons.home },
  { path: '/call-connect', labelKey: 'nav.calls', icon: icons.calls },
  { path: '/chat-with-strangers/messages', labelKey: 'nav.messages', icon: icons.messages },
  { path: '/chat-with-strangers', labelKey: 'nav.discover', icon: icons.strangers },
  { path: '/premium-chat', labelKey: 'nav.premiumChat', icon: icons.messages },
];

// Secondary destinations desktop profile dropdown + mobile More sheet
export const SECONDARY_LINKS = [
  { path: '/friends', labelKey: 'nav.friends', icon: icons.strangers },
  { path: '/confessions', labelKey: 'nav.confessions', icon: icons.confessions },
  { path: '/referrals', labelKey: 'nav.referEarn', icon: icons.gift },
  { path: '/coins', labelKey: 'nav.wallet', icon: icons.coins },
  { path: '/recents', labelKey: 'nav.recentCalls', icon: icons.history },
  { path: '/safety', labelKey: 'nav.help', icon: icons.help },
  { path: '/blog', labelKey: 'nav.blog', icon: icons.blog },
];

// Account/profile items used inside the secondary menu
export const ACCOUNT_LINKS = [{ path: '/profile', labelKey: 'nav.myProfile', icon: icons.profile }];

// Role-aware secondary links earners gain Earnings label on Wallet Transactions entry
export function getSecondaryLinks(isEarner = false) {
  if (!isEarner) return SECONDARY_LINKS;
  const base = SECONDARY_LINKS.map((l) =>
    l.path === '/coins' ? { ...l, labelKey: 'nav.earnings' } : l
  );
  const walletIdx = base.findIndex((l) => l.path === '/coins');
  const result = [...base];
  result.splice(walletIdx + 1, 0, {
    path: '/transactions',
    labelKey: 'nav.transactions',
    icon: icons.transactions,
  });
  return result;
}

// Active-state matcher shared across nav surfaces
export const isPathActive = (pathname, path) => {
  if (path === '/chat-with-strangers') return pathname.startsWith('/chat-with-strangers');
  if (path === '/friends') return pathname.startsWith('/friends');
  return pathname === path || pathname.startsWith(path + '/');
};
