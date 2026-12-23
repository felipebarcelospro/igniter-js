import { RootProvider } from 'fumadocs-ui/provider/next';
import './global.css';
import { Inter } from 'next/font/google';
import { HomeLayout } from 'fumadocs-ui/layouts/home';
import { baseOptions } from '@/app/layout.shared';
import { getDefaultMetadata } from '@/lib/metadata';
import { GoogleAnalytics } from '@next/third-parties/google';
import { FooterSection } from './(home)/(components)/footer-section';
import { FooterVisibility } from './(home)/(components)/footer-visibility';

const inter = Inter({
  subsets: ['latin'],
});

export const metadata = getDefaultMetadata();

export default function Layout({ children }: LayoutProps<'/'>) {
  const gaId = process.env.NEXT_PUBLIC_GA_ID;

  return (
    <html lang="en" className={inter.className} suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
      <RootProvider>
      <HomeLayout {...baseOptions()}>
          {children}
          <FooterVisibility>
            <FooterSection />
          </FooterVisibility>
        </HomeLayout>
        </RootProvider>
      </body>
      {gaId && <GoogleAnalytics gaId={gaId} />}
    </html>
  );
}
