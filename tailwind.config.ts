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
          'on-primary': themeColor('on-primary'),
          spin: themeColor('spin'),
          'on-spin': themeColor('on-spin'),
          well: themeColor('well'),
          success: themeColor('success'),
          error: themeColor('error'),
          warning: themeColor('warning'),
        },
      },
      transitionTimingFunction: {
        'out-strong': 'var(--ease-out)',
        'in-out-strong': 'var(--ease-in-out)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
