import { useQuery, UseQueryOptions } from '@tanstack/react-query';
import { paymentsAPI } from '../api';
import type { PaymentStatus } from '../types/api';

export const PAYMENT_STATUS_KEY = ['paymentStatus'] as const;

export function usePaymentStatusQuery(options: Partial<UseQueryOptions<PaymentStatus>> = {}) {
  return useQuery<PaymentStatus>({
    queryKey: PAYMENT_STATUS_KEY,
    queryFn: () => paymentsAPI.getStatus().then((r: { data: PaymentStatus }) => r.data),
    staleTime: 5 * 60_000,
    enabled: !!localStorage.getItem('user'),
    ...options,
  });
}