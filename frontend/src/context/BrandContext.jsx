import React, { createContext, useContext, useEffect } from 'react';
import { BRAND } from '../config/brand';

const BrandContext = createContext(BRAND);

/**
 * BrandProvider — injects brand tokens into the app.
 *
 * - Sets document.title to brandName
 * - Injects --color-brand-primary CSS variable if themeOverrides is set
 * - Exposes BRAND config to the whole component tree via useBrand()
 */

// Complexity is 5.3 It's time to do something...
export function BrandProvider({ children }) {
  // Complexity is 4 Everything is cool!
  useEffect(() => {
    // Page title
    document.title = BRAND.name;

    // Theme color overrides via CSS variables
    if (BRAND.themeOverrides) {
      const root = document.documentElement;
      if (BRAND.themeOverrides.primaryColor) {
        root.style.setProperty('--color-primary', BRAND.themeOverrides.primaryColor);
        root.style.setProperty('--color-brand-primary', BRAND.themeOverrides.primaryColor);
      }
      if (BRAND.themeOverrides.primaryHover) {
        root.style.setProperty('--color-primary-hover', BRAND.themeOverrides.primaryHover);
      }
    }
  }, []);

  return (
    <BrandContext.Provider value={BRAND}>
      {children}
    </BrandContext.Provider>
  );
}