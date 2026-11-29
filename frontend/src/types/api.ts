export interface UserProfile {
  id: number;
  name: string;
  gender: 'male' | 'female' | 'woman' | 'man';
  safe_mode: boolean;
  language?: string;
  city?: string;
  profile_picture?: string | null;
  is_online?: boolean;
  earner_tier?: 'starter' | 'growth' | 'premium' | 'elite';
  total_calls?: number;
  avg_rating?: number;
}

export interface PaymentStatus {
  isActive: boolean;
  plan?: string;
  expiresAt?: string | null;
}