import type { Metadata, Viewport } from 'next';
import './globals.css';
import { PwaRegister } from '@/components/PwaRegister';

export const metadata: Metadata = {
  title: 'AI-Map · 地图优先的 AI 旅行助手',
  description: 'Open-source, map-first AI travel companion built on MapLibre + OpenStreetMap. Zero map API fees.',
  manifest: '/manifest.webmanifest',
  applicationName: 'AI-Map',
  appleWebApp: { capable: true, title: 'AI-Map', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#2563EB',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="h-dvh overflow-hidden overscroll-none">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
