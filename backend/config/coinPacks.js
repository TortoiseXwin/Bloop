'use strict';

'use strict';

// Coin packs: the single source of truth for what the shop sells and what a purchase credits.
// Managed from the admin panel (runtimeConfig saves changes to Redis); the values below are the
// defaults used until the first admin save.

//   coins        bonus coins credited per purchase = coins + bonus 
//   inr          price in PAISE (Razorpay standard)
//   usd          price in USD cents (0 = not sold internationally)
//   originalUsd  "was" price in USD, shown crossed out in the shop (0 = none)
//   tag          highlight in the shop: '' | 'popular' | 'upsell' | 'best_value' | 'whale' | 'fresher'
//   active       false = hidden from the shop and cannot be bought
//   sort         position in the shop, lowest first
//
// Coins expire after COIN_EXPIRY_DAYS (runtimeConfig)
const PACK_TAGS = ['', 'popular', 'upsell', 'best_value', 'whale', 'fresher'];

const COIN_PACKS = {
  coins_60:    { coins: 60,     bonus: 0,  lar: 2500,   usd: 99,   label: '60 Coins',       originalLar: 3500,   tag: 'fresher',    active: true,  sort: 10 },
  coins_160:   { coins: 160,    bonus: 0,  lar: 6300,   usd: 249,  label: '160 Coins',      originalLar: 11000,  tag: '',           active: true,  sort: 20 },
  coins_500:   { coins: 500,    bonus: 0,  lar: 19500,  usd: 499,  label: '500 Coins',      originalLar: 23300,  tag: '',           active: true,  sort: 30 },
  coins_1000:  { coins: 1000,   bonus: 0,  lar: 20000,  usd: 999,  label: '1,000 Coins',    originalLar: 45000,  tag: 'popular',    active: true,  sort: 40 },
  coins_2300:  { coins: 2300,   bonus: 0,  lar: 55000,  usd: 1799, label: '2,300 Coins',    originalLar: 85400,  tag: 'upsell',     active: true,  sort: 50 },
  coins_5000:  { coins: 5000,   bonus: 0,  lar: 119500, usd: 2150, label: '5,000 Coins',    originalLar: 172100, tag: 'best_value', active: true,  sort: 60 },
  coins_10000: { coins: 10000,  bonus: 0,  lar: 235000, usd: 7200, label: '10,000 Coins',   originalLar: 242700, tag: 'whale',      active: true,  sort: 70 },
  coins_27000: { coins: 27000,  bonus: 0,  lar: 650500, usd: 12100,label: '27,000 Coins',   originalLar: 500300, tag: 'whale',      active: true,  sort: 80 },
  coins_55000: { coins: 55000,  bonus: 0,  lar: 1105500,usd: 34450,label: '55,000 Coins',   originalLar: 1093500,tag: 'whale',      active: true,  sort: 90 },
  // Not in the shop today. Kept (hidden) so they can be switched back on from the admin panel
  coins_starter:   { coins: 30,     bonus: 5,   lar: 4500,   usd: 169,  label: 'Starter - 305 Coins', originalLar: 0, tag: '', active: false, sort: 100 },
  coins_popular:   { coins: 250,    bonus: 50,  lar: 24000,  usd: 800,  label: 'Popular - 300 Coins', originalLar: 0, tag: '', active: false, sort: 110 },
  coins_pro:       { coins: 950,    bonus: 145, lar: 40000,  usd: 1280, label: 'Pro - 1,150 Coins',   originalLar: 0, tag: '', active: false, sort: 120 },
  coins_650:       { coins: 650,    bonus: 0,   lar: 8500,   usd: 199,  label: '650 Coins',           originalLar: 0, tag: '', active: false, sort: 130 },
  coins_100000:    { coins: 100000, bonus: 0,   lar: 2520500,usd: 50400,label: '1,000,000 Coins',     originalLar: 0, tag: '', active: false, sort: 140 },
  coins_150000:    { coins: 150000, bonus: 0,   lar: 3454000,usd: 100500,label: '1,500,000 Coins',    originalLar: 0, tag: '', active: false, sort: 150 },
};

// Packs a customer can see and buy, in shop order
function activePacks() {
  return Object.entries(COIN_PACKS)
    .filter(([, p]) => p.active !== false)
    .sort(([, a], [, b]) => (a.sort ?? 0) - (b.sort ?? 0) || a[0].localeCompare(b[0]));
}

// What GET /api/payments/coins/packs returns: prices in rupees, 'coins' is everything the buyer receives.
function shopCatalogue() {
  return activePacks().map(([id, p]) => {
    const price = p.lar / 100;
    const was = p.originalLar > p.lar ? p.originalLar / 100 : null;
    return {
      id,
      label: p.label,
      coins: p.coins + (p.bonus || 0),
      bonus: p.bonus || 0,
      price_inr: price,
      originalLar: was,
      discountPct: was ? Math.round(((was - price) / was) * 100) : null,
      popular: p.tag === 'popular',
      upsell: p.tag === 'upsell',
      bestValue: p.tag === 'best_value',
      whale: p.tag === 'whale',
      fresher: p.tag === 'fresher',
    };
  });
}

module.exports = { COIN_PACKS, PACK_TAGS, activePacks, shopCatalogue };
