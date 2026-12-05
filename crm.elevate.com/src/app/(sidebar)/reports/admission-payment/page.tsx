import { redirect } from 'next/navigation';

type SearchParams = Record<string, string | string[] | undefined>;

export default async function LegacyAdmissionPaymentReportPage({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<never> {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string') query.set(key, value);
  }
  redirect(`/reports/site-survey${query.size ? `?${query.toString()}` : ''}`);
}
