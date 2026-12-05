import 'server-only';
import { apiFetch } from '@/lib/api/client';

export async function fetchMetaVerifyToken(): Promise<{ verifyToken: string }> {
  const response = await apiFetch<{ data: { verifyToken: string } }>('/integrations/meta/verify-token/copy', { method: 'POST' });
  return response.data;
}
