import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: '映物 Studio · 商品图 Agent', description: '一张商品照，让灵感变成下一张好图。', icons: { icon: '/favicon.svg' } };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="zh-CN"><body>{children}</body></html>; }
