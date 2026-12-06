import { ReactNode, HTMLAttributes } from 'react';
import s from './Card.module.css';

type Padding = 'sm' | 'md' | 'lg';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: Padding;
  interactive?: boolean;
  children: ReactNode;
}

export default function Card({
  padding = 'md',
  interactive = false,
  children,
  className = '',
  onClick,
  ...rest
}: CardProps) {
  const classes = [
    s.card,
    s[padding],
    interactive || onClick ? s.interactive : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} onClick={onClick} {...rest}>
      {children}
    </div>
  );
}
