'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchInvoiceCustomersPage, InvoiceCustomer } from '@/lib/api/invoice-api';

type CustomerSearch = {
  search: string;
  nextPage: number;
  hasMore: boolean;
  loading: boolean;
  controller: AbortController;
};

export function useInvoiceCustomerPages(open: boolean, search: string) {
  const [customers, setCustomers] = useState<InvoiceCustomer[]>([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState('');
  const currentSearch = useRef<CustomerSearch | null>(null);

  const load = useCallback(async (context: CustomerSearch) => {
    if (context.loading || !context.hasMore || context.controller.signal.aborted) return;
    context.loading = true;
    setLoading(true);
    setError('');
    try {
      const result = await fetchInvoiceCustomersPage(context.nextPage, context.search, context.controller.signal);
      if (currentSearch.current !== context || context.controller.signal.aborted) return;
      setCustomers((previous) => {
        const ids = new Set(previous.map((customer) => customer.id));
        return [...previous, ...result.customers.filter((customer) => !ids.has(customer.id))];
      });
      context.nextPage = result.page + 1;
      context.hasMore = result.hasMore;
      setPage(result.page);
      setHasMore(result.hasMore);
    } catch (failure) {
      if (currentSearch.current !== context || context.controller.signal.aborted) return;
      setError(failure instanceof Error ? failure.message : 'Could not load customers.');
    } finally {
      context.loading = false;
      if (currentSearch.current === context && !context.controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const context: CustomerSearch = {
      search: search.trim(), nextPage: 1, hasMore: true, loading: true, controller: new AbortController(),
    };
    currentSearch.current = context;
    setCustomers([]);
    setPage(0);
    setHasMore(true);
    setError('');
    setLoading(true);
    const timer = setTimeout(() => {
      context.loading = false;
      void load(context);
    }, context.search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      context.controller.abort();
      if (currentSearch.current === context) currentSearch.current = null;
    };
  }, [open, search, load]);

  const loadMore = useCallback(() => {
    if (currentSearch.current) void load(currentSearch.current);
  }, [load]);

  return { customers, page, loading, hasMore, error, loadMore };
}
