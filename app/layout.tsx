import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CueFlow — Your next great game',
  description: 'Reserve your billiards table. Einfach deinen Billardtisch reservieren.',
  icons: { icon: { url: '/cueflow.png', type: 'image/png' } },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="de"><body>{children}</body></html>;
}
