/**
 * Shared motion tokens for framer-motion.
 * Mirrors the CSS variables in globals.css (--ease-out, --ease-in-out).
 */
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;

export const ENTER = { duration: 0.25, ease: EASE_OUT } as const;
export const EXIT = { duration: 0.15, ease: EASE_OUT } as const;
