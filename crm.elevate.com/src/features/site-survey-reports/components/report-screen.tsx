import { unstable_rethrow } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { getSiteSurveyReport } from '../api';
import { indiaDate, parseSurveyQuery, type SurveyQuery } from '../report-utils';
import { SiteSurveyReportContent } from './site-survey-report-content';
import { SurveyReportFilters } from './report-filters';
import { SurveyReportActions } from './report-actions';

export async function SiteSurveyReportScreen({ query }: { query: SurveyQuery }): Promise<React.JSX.Element> {
  const today = indiaDate();
  const displayed = { ...query, from: query.from ?? `${today.slice(0, 7)}-01`, to: query.to ?? today };
  try {
    const filters = parseSurveyQuery(displayed);
    const report = await getSiteSurveyReport(filters);
    return <SiteSurveyReportContent report={report} />;
  } catch (error) {
    unstable_rethrow(error);
    const invalid = error instanceof Error && error.name === 'ZodError';
    const message = error instanceof Error ? error.message : 'Could not load Site Survey Reports';
    return <div className="space-y-6"><h1 className="text-3xl font-bold tracking-tight">Site Survey Reports</h1><SurveyReportFilters query={displayed} /><Card><CardContent className="space-y-4 p-6"><p role="alert" className="text-destructive">{invalid ? 'Check the report filters and enter valid dates with the start date on or before the end date.' : message}</p><SurveyReportActions /></CardContent></Card></div>;
  }
}
