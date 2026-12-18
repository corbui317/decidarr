'use client';

import { MotionConfig } from 'framer-motion';

/** With the OS reduced-motion setting on, framer skips transform motion and keeps opacity fades. */
export default function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
