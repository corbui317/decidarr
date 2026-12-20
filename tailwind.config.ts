import type { Config } from 'tailwindcss';

/**
 * A theme color read from its CSS variable, so the active theme decides it. Tailwind cannot
 * apply an opacity modifier (`bg-decidarr-primary/20`) to a plain `var()`, so a modifier is
 * mixed in with color-mix instead.
 */
function themeColor(name: string): string {
  const color = ({ opacityValue }: { opacityValue?: string }) =>
    opacityValue === undefined || opacityValue === '1'
      ? `var(--decidarr-${name})`
      : `color-mix(in srgb, var(--decidarr-${name}) calc(${opacityValue} * 100%), transparent)`;
  // Tailwind 3 accepts a color function at runtime; its Config type only lists strings.
  return color as unknown as string;
}

const config: Config = {
  // Compiles every hover: variant into @media (hover: hover) so a tap never leaves a control stuck in :hover.
  future: { hoverOnlyWhenSupported: true },
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        decidarr: {
          primary: themeColor('primary'),
          secondary: themeColor('secondary'),
          dark: themeColor('dark'),
          accent: themeColor('accent'),
          surface: themeColor('surface'),
          text: themeColor('text'),
          'text-muted': themeColor('text-muted'),
          border: themeColor('border'),
          success: '#22c55e',
          error: '#ef4444',
        },
      },
      animation: {
        'spin-slot': 'spinSlot 0.1s linear infinite',
        'spin-slow': 'spin 3s linear infinite',
        'pulse-glow': 'pulseGlow 2s ease-in-out infinite',
        'neon-flicker': 'neonFlicker 3s ease-in-out infinite',
        'shimmer': 'shimmer 2s infinite',
      },
      keyframes: {
        spinSlot: {
          '0%': { transform: 'translateY(0)' },
          '100%': { transform: 'translateY(-100%)' },
        },
        pulseGlow: {
          '0%, 100%': { boxShadow: '0 0 20px var(--decidarr-glow)' },
          '50%': { boxShadow: '0 0 40px var(--decidarr-glow-strong)' },
        },
        neonFlicker: {
          '0%, 19%, 21%, 23%, 25%, 54%, 56%, 100%': {
            textShadow: '0 0 4px var(--decidarr-primary), 0 0 11px var(--decidarr-primary), 0 0 19px var(--decidarr-primary)',
          },
          '20%, 24%, 55%': {
            textShadow: 'none',
          },
        },
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
