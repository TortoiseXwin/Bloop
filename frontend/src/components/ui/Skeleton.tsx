import { CSSProperties } from 'react';
import s from './Skeleton.module.css';

interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  borderRadius?: string | number;
  className?: string;
}

export default function Skeleton({ width, height, borderRadius, className = '' }: SkeletonProps) {
  const style: CSSProperties = {};
  if (width !== undefined) style.width = typeof width === 'number' ? `${width}px` : width;
  if (height !== undefined) style.height = typeof height === 'number' ? `${height}px` : height;
  if (borderRadius !== undefined)
    style.borderRadius = typeof borderRadius === 'number' ? `${borderRadius}px` : borderRadius;

  return <div className={[s.skeleton, className].filter(Boolean).join(' ')} style={style} aria-hidden="true" />;
}
