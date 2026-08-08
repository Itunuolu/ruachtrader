import type { Metadata } from 'next';
import './styles.css';

export const metadata: Metadata = {
  title: 'RuachTrader Admin',
  description: 'RuachTrader administration dashboard',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>): React.ReactElement {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
