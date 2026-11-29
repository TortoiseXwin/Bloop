import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandProvider } from '../context/BrandContext';
import { CoinsProvider } from '../context/CoinsContext';
import { WalletProvider } from '../context/WalletContext';
import { AccessGateProvider } from '../context/AccessGateContext';
import { SafeModeProvider } from '../context/SafeModeContext';
import { ToastProvider } from '../context/ToastContext';
import ErrorBoundary from '../components/shared/ErrorBoundary';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export { queryClient };

export default function AppProviders({ children }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <BrandProvider>
          <CoinsProvider>
            <WalletProvider>
              <AccessGateProvider>
                <SafeModeProvider>
                  <ToastProvider>
                    <ErrorBoundary>
                      {children}
                    </ErrorBoundary>
                  </ToastProvider>
                </SafeModeProvider>
              </AccessGateProvider>
            </WalletProvider>
          </CoinsProvider>
        </BrandProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}