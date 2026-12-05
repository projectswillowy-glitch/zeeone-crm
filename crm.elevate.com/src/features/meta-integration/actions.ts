'use server';

import { fetchMetaVerifyToken } from './api';

export async function copyMetaVerifyToken(): Promise<{ verifyToken: string }> {
  return fetchMetaVerifyToken();
}
