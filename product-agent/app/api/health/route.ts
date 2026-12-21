import { cloudConfigured } from '@/server/cloud';
export const dynamic = 'force-dynamic';
export function GET() {
  return Response.json({ configured: cloudConfigured(), transport: 'cloud' }, { headers: { 'Cache-Control': 'no-store' } });
}
