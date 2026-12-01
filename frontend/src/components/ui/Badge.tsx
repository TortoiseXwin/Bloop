import { ReactNode } from 'react';
import s from './Badge.module.css';

type Variant = 'default' | 'primary' | 'success' | 'warning' | 'danger';

interface BadgeProps {
  variant?: Variant;
  children: ReactNode;
  className?: string;
}

export default function Badge({ variant = 'default', children, className = '' }: BadgeProps) {
  return (
    <span className={[s.badge, s[variant], className].filter(Boolean).join(' ')}>
      {children}
    </span>
  );
}
