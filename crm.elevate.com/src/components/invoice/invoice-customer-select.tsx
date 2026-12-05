'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { InvoiceCustomer as Customer } from '@/lib/api/invoice-api';
import { useInvoiceCustomerPages } from '@/components/invoice/use-invoice-customer-pages';

export function CustomerSelect({ value, onChange, onNew }: { value: Customer | null; onChange: (customer: Customer | null) => void; onNew: () => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { customers, page, loading, hasMore, error, loadMore } = useInvoiceCustomerPages(open, search);
  const scrollRoot = useRef<HTMLDivElement>(null);
  const checkpointRow = useRef<HTMLButtonElement>(null);
  const checkpoint = page * 10 - 5;

  useEffect(() => {
    if (!open || loading || error || !hasMore || !checkpointRow.current || !scrollRoot.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMore();
    }, { root: scrollRoot.current });
    observer.observe(checkpointRow.current);
    return () => observer.disconnect();
  }, [open, page, loading, error, hasMore, loadMore]);

  useEffect(() => {
    if (scrollRoot.current) scrollRoot.current.scrollTop = 0;
  }, [search]);
  return <div className="space-y-3">
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button type="button" variant="outline" className="h-10 w-full justify-between font-normal text-muted-foreground">
        <span className="flex items-center gap-2">{value ? <><span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{value.name[0]}</span><span className="text-foreground">{value.name}</span></> : <><Search className="size-4" /> Select or search a customer</>}</span><ChevronDown className="size-4" />
      </Button></PopoverTrigger>
      <PopoverContent align="start" className="w-[min(420px,calc(100vw-2rem))] p-0">
        <div className="border-b p-2"><div className="relative"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input autoFocus maxLength={160} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search customers" className="pl-8" /></div></div>
        <div ref={scrollRoot} className="max-h-56 overflow-auto p-1" aria-busy={loading} onScroll={() => {
          if (loading || error || !hasMore || !scrollRoot.current || !checkpointRow.current) return;
          if (checkpointRow.current.getBoundingClientRect().top <= scrollRoot.current.getBoundingClientRect().bottom) loadMore();
        }}>
          {customers.map((customer, index) => <button
            type="button" key={customer.id}
            ref={index + 1 === checkpoint ? checkpointRow : undefined}
            onFocus={() => { if (index + 1 >= checkpoint && !error && hasMore) loadMore(); }}
            onClick={() => { onChange(customer); setSearch(''); setOpen(false); }}
            className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-sm hover:bg-muted"
          >
            <span><span className="block font-medium">{customer.name}</span><span className="text-xs text-muted-foreground">{[customer.email, customer.phone, customer.sourceType === 'admission' ? 'Admission' : customer.sourceType === 'enquiry' ? 'Enquiry' : 'Customer'].filter(Boolean).join(' · ')}</span></span>
            {value?.id === customer.id && <Check className="size-4 text-primary" />}
          </button>)}
          {loading && <p role="status" className="px-3 py-4 text-center text-sm text-muted-foreground">Loading customers…</p>}
          {error && <div role="alert" className="p-3 text-center text-sm"><p>{error}</p><Button type="button" variant="ghost" size="sm" onClick={loadMore}>Retry</Button></div>}
          {!loading && !error && customers.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No matching customers.</p>}
        </div>
        <div className="border-t p-2"><Button type="button" variant="outline" className="w-full" onClick={() => { setOpen(false); onNew(); }}><Plus className="size-4" /> New Customer</Button></div>
      </PopoverContent>
    </Popover>
    {value && <div className="grid gap-3 sm:grid-cols-2">
      {[['Billing Address', value.address || 'No billing address saved'], ['Shipping Address', value.address || 'Same as billing address']].map(([label, address]) => <div key={label} className="rounded-md border bg-muted/10 p-3"><div className="mb-2 text-xs font-medium text-muted-foreground">{label}</div><p className="text-sm leading-5">{address}</p></div>)}
    </div>}
  </div>;
}
