/**
 * Single source of truth for app branding.
 * Edit here to rename / re-skin - all logos, loaders, and on-screen brand
 * mentions read from this file.
 *
 * -- MULTI-UI / WHITE-LABEL ARCHITECTURE ---------------------------------
 * Each branded frontend is a separate deployment of this codebase with its own
 * brand.js. All instances share a single backend (same user IDs, messages, etc.)
 *
 * Cross-brand identity problem - solution:
 * User A uses "Spark", User B uses "Nova". They can't refer to each other's
 * app by name. Instead, both apps share a common `networkName` ("Bloop Network").
 * System messages, emails, and interoperability notices use networkName.
 * The user's own app shows brandName; shared contexts show networkName.
 *
 * NOTE: index.html, public/manifest.json and package.json currently use
 * "DateConnect" as the public-facing name. If renaming to BRAND.name,
 * update those three files manually as a separate step.
 */
export const BRAND = {
  // -- Per-franchise identity --------------------------------------------
  // Display name used in copy ("Welcome to {name}", etc.)
  name: 'Bloop',
  // Lowercase wordmark rendered inside the logo
  shortName: 'bloop',
  // Marketing one-liner

  // -- Shared network identity (cross-brand interoperability) ------------
  // The neutral name used in system messages, emails, and between users on
  // different branded frontends. Both "Spark" and "Nova" users see this
  // in conversation headers: "Secure connection via Bloop Network"

  // -- Visual ------------------------------------------------------------
  // Default loading message used by BloopLoader
  loadingMessage: 'Loading...',
  logo: {
    // Light-mode gradient (start -> end)
    gradientFrom: '#667eea',
    gradientTo: '#8b5cf6',
    // Dark-mode gradient
    gradientFromDark: '#818cf8',
    gradientToDark: '#f093fb',
  },

  // -- Theme overrides (CSS variable values) -----------------------------
  // Set themeOverrides to null to use the default CSS variables from index.css.
  // To re-skin a franchise: provide a primaryColor and the BrandContext will
  // inject it as --color-brand-primary, overriding --color-primary globally.
  themeOverrides: null,
  // Example for a franchise with red branding:
  // themeOverrides: { primaryColor: '#e53e3e', primaryHover: '#c53030' },

  // -- Feature flags (enable/disable features per franchise) -------------
  featureFlags: {
    i18nEnabled: true,
  },

  // -- Ad configuration --------------------------------------------------

  // -- Expert marketplace config -----------------------------------------
  expertCategories: [], // Replaced by premium Filters panel in ExpertCallsPage
  appVersion: '1.5.6 (20250175)',
};