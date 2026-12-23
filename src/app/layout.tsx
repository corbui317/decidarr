import type { Metadata, Viewport } from 'next';
import { Archivo, Inter } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { AppProvider } from '@/context/AppContext';
import { PreferencesProvider } from '@/context/PreferencesContext';
import { ThemeProvider } from '@/context/ThemeContext';
import ErrorBoundary from '@/components/ErrorBoundary';
import ErrorLogger from '@/components/ErrorLogger';
import PwaRegistration from '@/components/PwaRegistration';
import MotionProvider from '@/components/MotionProvider';

const inter = Inter({ subsets: ['latin'] });
// The width axis gives the wide marquee cut that .font-display asks for.
const archivo = Archivo({ subsets: ['latin', 'latin-ext'], axes: ['wdth'], variable: '--font-display' });

export const metadata: Metadata = {
  title: 'Decidarr - Plex Movie Roulette',
  description: "Can't decide what to watch? Let fate decide!",
  applicationName: 'Decidarr',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Decidarr',
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [{ url: '/icons/icon-192.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/icons/icon-192.svg', type: 'image/svg+xml' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // The on-screen keyboard shrinks the layout viewport on Android Chrome, so dvh and bottom-pinned UI follow it.
  interactiveWidget: 'resizes-content',
  // Matches the header (--decidarr-secondary) of the default theme; ThemeContext keeps it in step with the active theme.
  themeColor: '#19171c',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* Puts this browser's last theme on the first paint, before React has loaded. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('decidarr-theme');if(t)document.documentElement.setAttribute('data-theme',t)}catch(e){}",
          }}
        />
      </head>
      <body className={`${inter.className} ${archivo.variable} bg-decidarr-dark text-decidarr-text safe-area-padding`}>
        <MotionProvider>
          <ErrorBoundary>
            <AppProvider>
              <AuthProvider>
                <PreferencesProvider>
                  <ThemeProvider>
                    <ErrorLogger />
                    <PwaRegistration />
                    {children}
                  </ThemeProvider>
                </PreferencesProvider>
              </AuthProvider>
            </AppProvider>
          </ErrorBoundary>
        </MotionProvider>
      </body>
    </html>
  );
}
