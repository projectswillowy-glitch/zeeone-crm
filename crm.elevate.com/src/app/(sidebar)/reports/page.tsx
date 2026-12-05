import { canViewFinancialReport } from '@/features/financial-reports/permissions';
import { canViewExpenseAnalysis } from '@/features/expense-reports/permissions';
import { canViewSiteSurveyReports } from '@/features/site-survey-reports/permissions';
import { canViewBranchAnalytics } from '@/features/branch-reports/permissions';
import { hasFeatureAccess } from '@/lib/permissions';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getReportDashboardData } from '@/server/actions/report-actions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  IconUsers,
  IconBuilding,
  IconCash,
  IconReceipt,
  IconChartBar,
  IconTrendingUp,
  IconAlertTriangle,
  IconArrowRight,
  IconFileAnalytics,
} from '@tabler/icons-react';
import { PageContainer, PageHeader } from '@/components/ui/page-header';
import { KpiCard } from '@/components/dashboard/kpi-card';

export default async function ReportsPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect('/login');
  }

  // Get dashboard data safely
  let dashboardData: any = null;
  try {
    const dashboardResult = await getReportDashboardData({});
    dashboardData = dashboardResult?.data;
  } catch (err: any) {
    console.warn('[Reports] Notice fetching dashboard report data:', err?.message || err);
  }

  // Graceful fallback data if database is momentarily unreachable
  if (!dashboardData) {
    dashboardData = {
      summaryCards: [
        { title: 'Total Enquiries', value: 0, trend: { value: '0%', type: 'up' }, icon: 'Users', color: 'blue' },
        { title: 'Total Admissions', value: 0, trend: { value: '0%', type: 'up' }, icon: 'UserCheck', color: 'green' },
        { title: 'Total Revenue', value: '₹0', trend: { value: '0%', type: 'up' }, icon: 'TrendingUp', color: 'emerald' },
        { title: 'Total Expenses', value: '₹0', trend: { value: '0%', type: 'down' }, icon: 'TrendingDown', color: 'red' },
      ],
      availableReports: [],
      recentActivity: [],
    };
  }
  const userRole = session.user.role || 'telecaller';

  // Define all available reports with their details
  const allReports = [
    {
      id: 'telecaller',
      title: 'Telecaller Performance',
      description:
        'Individual telecaller call metrics, lead conversion rates, and monthly productivity KPIs.',
      icon: IconUsers,
      href: '/reports/telecaller',
      features: [
        'Performance Metrics',
        'Conversion Analysis',
        'Call Statistics',
        'Follow-up Tracking',
      ],
      accessRoles: ['admin', 'executive', 'telecaller'],
    },
    {
      id: 'branch',
      title: 'Branch Analytics',
      description:
        'Cross-branch performance benchmarking, regional lead distribution, and center volume.',
      icon: IconBuilding,
      href: '/reports/branch',
      features: [
        'Branch Comparison',
        'Regional Performance',
        'Enquiry Distribution',
        'Revenue Analysis',
      ],
      accessRoles: ['admin', 'executive'],
    },
    {
      id: 'site-survey',
      title: 'Site Survey Reports',
      description:
        'Survey stages, document readiness, installation progress, collections, and customer balances.',
      icon: IconCash,
      href: '/reports/site-survey',
      features: [
        'Survey Progress',
        'Document Readiness',
        'Installation Stages',
        'Collections & Balances',
      ],
      accessRoles: ['admin', 'executive'],
    },
    {
      id: 'expense',
      title: 'Expense Analysis',
      description:
        'Expense transactions, category totals, recorder analysis, and monthly spending trends.',
      icon: IconReceipt,
      href: '/reports/expense',
      features: ['Category Breakdown', 'Transaction Ledger', 'Recorded By Analysis', 'Monthly Trends'],
      accessRoles: ['admin', 'executive'],
    },
    {
      id: 'invoice',
      title: 'Invoice Reports',
      description:
        'Issued invoice values, actual paid balances, partial payments, and due-date aging.',
      icon: IconChartBar,
      href: '/reports/invoice',
      features: ['Status Tracking', 'Payment Timeline', 'Aging Analysis', 'Revenue Reports'],
      accessRoles: ['admin', 'executive'],
    },
    {
      id: 'income',
      title: 'Income Analysis',
      description:
        'Recorded invoice payments by payment date, payment method, service category, and month.',
      icon: IconTrendingUp,
      href: '/reports/income',
      features: ['Payment Ledger', 'Monthly Collections', 'Payment Methods', 'Service Categories'],
      accessRoles: ['admin', 'executive'],
    },
    {
      id: 'pending-payment',
      title: 'Pending Payments',
      description:
        'Current site survey balances, customer contacts, due dates, and collection priorities.',
      icon: IconAlertTriangle,
      href: '/reports/pending-payment',
      features: [
        'Outstanding Tracking',
        'Aging Analysis',
        'Customer Balances',
        'Priority Management',
      ],
      accessRoles: ['admin', 'executive', 'telecaller'],
    },
  ];

  const accessibleReports = allReports.filter((report) => {
    if (report.id === 'telecaller') return hasFeatureAccess(session.user, 'reports');
    if (report.id === 'branch') return canViewBranchAnalytics(session.user);
    if (report.id === 'site-survey') return canViewSiteSurveyReports(session.user);
    if (report.id === 'expense') return canViewExpenseAnalysis(session.user);
    if (report.id === 'invoice' || report.id === 'income' || report.id === 'pending-payment') return canViewFinancialReport(session.user, report.id);
    return report.accessRoles.includes(userRole);
  });

  return (
    <PageContainer>
      <PageHeader
        title="Reports & Intelligence"
        description="Comprehensive operational analytics, telecaller benchmarks, and financial metrics."
      />

      {/* Key Metrics Overview */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {dashboardData.summaryCards.map((card: any, index: number) => {
          const indicatorColors = ['amber', 'emerald', 'blue', 'purple'];
          const descriptions = [
            'Total active candidates and lead interactions',
            'Successfully enrolled students across programs',
            'Cumulative gross collections and invoiced value',
            'Ongoing operational tasks and service actions',
          ];

          return (
            <KpiCard
              key={index}
              title={card.title}
              value={card.value}
              indicatorColor={indicatorColors[index % indicatorColors.length]}
              trend={
                card.trend
                  ? {
                      value: card.trend.value,
                      isPositive: card.trend.type === 'up',
                      label: 'vs last period',
                    }
                  : undefined
              }
              description={descriptions[index] || 'System activity and operational performance'}
            />
          );
        })}
      </div>

      {/* Quick Launchpad */}
      <div className="rounded-xl border border-border/80 bg-card p-4 shadow-sm">
        <div className="flex items-center gap-2 mb-3">
          <IconFileAnalytics className="h-4 w-4 text-primary" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Direct Access Shortcuts
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {accessibleReports.map((report) => (
            <Button
              key={report.id}
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs font-medium hover:bg-muted/60"
              asChild
            >
              <Link href={report.href}>
                <report.icon className="h-3.5 w-3.5 text-primary" />
                <span>{report.title}</span>
              </Link>
            </Button>
          ))}
        </div>
      </div>

      {/* Available Reports Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">Available Dashboards</h2>
          <Badge variant="secondary" className="text-xs font-medium">
            {accessibleReports.length} modules active
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {accessibleReports.map((report) => {
            const IconComponent = report.icon;
            return (
              <Card
                key={report.id}
                className="group border-border/80 shadow-sm hover:border-primary/40 hover:shadow-md transition-all flex flex-col justify-between"
              >
                <CardHeader className="p-4 pb-3">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <IconComponent className="h-5 w-5" />
                    </div>
                    <Badge variant="outline" className="font-mono text-[10px] uppercase text-muted-foreground">
                      {report.id}
                    </Badge>
                  </div>
                  <CardTitle className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                    {report.title}
                  </CardTitle>
                  <CardDescription className="text-xs text-muted-foreground leading-relaxed mt-1">
                    {report.description}
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-4 pt-0 space-y-3">
                  <div className="rounded-lg bg-muted/30 p-2.5 border border-border/40">
                    <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1.5">
                      Included Modules
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {report.features.map((feature, index) => (
                        <div key={index} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <div className="h-1 w-1 rounded-full bg-primary" />
                          <span className="truncate">{feature}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="pt-1">
                    <Button
                      asChild
                      size="sm"
                      className="w-full h-8 text-xs font-medium justify-between group-hover:bg-primary group-hover:text-primary-foreground transition-all"
                    >
                      <Link href={report.href}>
                        <span>Launch Analytics</span>
                        <IconArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </PageContainer>
  );
}

