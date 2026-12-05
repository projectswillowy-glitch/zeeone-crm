'use client';

import { useState } from 'react';
import { Copy, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth-client';
import { copyMetaVerifyToken } from '../actions';

export function MetaIntegrationCard() {
  const { data, isPending } = useSession();
  const [copying, setCopying] = useState(false);
  if (isPending || data?.user.role !== 'admin') return null;

  async function handleCopy(): Promise<void> {
    setCopying(true);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      const { verifyToken } = await copyMetaVerifyToken();
      await navigator.clipboard.writeText(verifyToken);
      toast.success('Token copied');
    } catch {
      toast.error('Could not copy the token. Please try again and allow clipboard access.');
    } finally {
      setCopying(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Meta integration</CardTitle>
        <CardDescription>Copy this fixed token into the Verify token field in your Meta webhook settings.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-sm font-medium">Webhook verify token</p>
        <Button type="button" variant="outline" className="w-full justify-between sm:max-w-sm" aria-label="Copy Meta webhook verify token" disabled={copying} onClick={handleCopy}>
          <span className="font-mono tracking-widest" aria-hidden="true">----------------</span>
          {copying ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        </Button>
        <p className="text-xs text-muted-foreground">Click the masked token to copy it. The token stays hidden.</p>
      </CardContent>
    </Card>
  );
}
