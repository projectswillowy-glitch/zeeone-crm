import type { ReactNode } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { IconBuilding } from '@tabler/icons-react';
import { KpiCard } from '@/components/dashboard/kpi-card';
import type { BranchReport } from '@/types/reports';
import { branchMoney, branchReportCSV, indiaDateKey } from '@/features/branch-reports/report-utils';
import { BranchReportActions } from '@/features/branch-reports/components/branch-report-actions';

export function BranchReportContent({ reportData, filters }: { reportData: BranchReport; filters: ReactNode }): React.JSX.Element {
  const totalRevenue = reportData.summary.totalRevenue;
  const totalEnquiries = reportData.summary.totalEnquiries;
  const averageConversion = reportData.summary.conversionRate;
  const topBranch = reportData.performance.find(branch => branch.branchId === reportData.topPerformingBranchId);
  const revenueShare = Number(totalRevenue) > 0 && topBranch
    ? Math.round(Number(topBranch.totalRevenue) / Number(totalRevenue) * 100) : 0;

  const getBranchPerformanceColor = (conversionRate: number): string => {
    if (conversionRate >= 20) return 'bg-primary/10 text-primary';
    if (conversionRate >= 10) return 'bg-secondary text-secondary-foreground';
    return 'bg-muted text-muted-foreground';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Branch Analytics Report</h1>
          <p className="text-muted-foreground">
            Branch-wise performance comparison and regional insights
          </p>
        </div>
        <BranchReportActions
          csv={branchReportCSV(reportData)}
          filename={`branch-report-${indiaDateKey(new Date(reportData.filters.dateRange!.from))}-${indiaDateKey(new Date(reportData.filters.dateRange!.to))}.csv`}
        />
      </div>

      {filters}
      <p className="text-sm text-muted-foreground">
        Eligible leads were created by the period end; {reportData.summary.newEnquiries} new leads were created in the period.
        Conversions count distinct leads with a submitted site survey in the period.
        Collections use receipt payment dates and include older projects. All dates use India time.
        Active projects show the current submitted projects that are not installed or cancelled.
      </p>
      {reportData.performance.length === 0 && (
        <Card><CardContent className="p-6 text-muted-foreground" role="status">No branches match these filters.</CardContent></Card>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <KpiCard
          title="Total Branches"
          value={reportData.totalBranches}
          indicatorColor="blue"
          description="Operational centers and branch offices"
          showChevron={false}
        />
        <KpiCard
          title="Eligible Leads"
          value={totalEnquiries}
          indicatorColor="emerald"
          description="Leads created by the selected period end"
          showChevron={false}
        />
        <KpiCard
          title="Collections"
          value={`${branchMoney(totalRevenue)}`}
          indicatorColor="purple"
          description="Receipts paid during the selected period"
          showChevron={false}
        />
        <KpiCard
          title="Survey Conversion"
          value={`${averageConversion.toFixed(1)}%`}
          indicatorColor="amber"
          description="Lead-to-site-survey conversion rate"
          showChevron={false}
        />
      </div>

      {/* Report Tabs */}
      <Tabs defaultValue="comparison" className="space-y-6">
        <TabsList className="grid h-auto w-full grid-cols-2 md:grid-cols-4">
          <TabsTrigger value="comparison">Branch Comparison</TabsTrigger>
          <TabsTrigger value="performance">Regional Performance</TabsTrigger>
          <TabsTrigger value="distribution">Enquiry Distribution</TabsTrigger>
          <TabsTrigger value="insights">Collections Analysis</TabsTrigger>
        </TabsList>

        <TabsContent value="comparison" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Branch Performance Comparison</CardTitle>
              <CardDescription>
                Compare performance metrics across all branches
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {reportData.performance.map((branch) => (
                  <div key={branch.branchId} className="flex flex-wrap items-center justify-between gap-4 p-4 border rounded-lg">
                    <div className="flex items-center gap-4">
                      <div className="h-12 w-12 bg-blue-100 rounded-lg flex items-center justify-center">
                        <IconBuilding className="h-6 w-6 text-blue-600" />
                      </div>
                      <div>
                        <div className="font-medium">{branch.branchName}</div>
                        <div className="text-sm text-muted-foreground">
                          {branch.totalEnquiries} eligible leads • {branch.totalAdmissions} survey conversions
                        </div>
                      </div>
                    </div>
                    <div className="text-right space-y-2">
                      <div className="flex items-center gap-2">
                        <Badge className={getBranchPerformanceColor(branch.conversionRate)}>
                          {branch.conversionRate}% conversion
                        </Badge>
                      </div>
                      <div className="text-sm font-medium">{branchMoney(branch.totalRevenue)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="performance" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Regional Performance Metrics</CardTitle>
              <CardDescription>
                Detailed performance analysis for each branch
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {reportData.performance.map((branch) => (
                  <Card key={branch.branchId}>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-lg">{branch.branchName}</CardTitle>
                      <CardDescription>Performance overview</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="text-center">
                          <div className="text-2xl font-bold text-blue-600">{branch.totalEnquiries}</div>
                          <div className="text-sm text-muted-foreground">Eligible Leads</div>
                        </div>
                        <div className="text-center">
                          <div className="text-2xl font-bold text-green-600">{branch.totalAdmissions}</div>
                          <div className="text-sm text-muted-foreground">Site Survey Conversions</div>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="text-sm font-medium">Conversion Rate</span>
                          <span className="text-sm font-bold">{branch.conversionRate}%</span>
                        </div>
                        <Progress value={branch.conversionRate} className="w-full" />
                      </div>
                      <div className="pt-2 border-t">
                        <div className="flex justify-between items-center">
                          <span className="text-sm text-muted-foreground">Collections</span>
                          <span className="font-medium">{branchMoney(branch.totalRevenue)}</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-sm text-muted-foreground">Active Projects</span>
                          <span className="font-medium">{branch.activeStudents}</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-sm text-muted-foreground">Collection per Lead</span>
                          <span className="font-medium">{branchMoney(branch.averageEnquiryValue)}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="distribution" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Enquiry Distribution Analysis</CardTitle>
              <CardDescription>
                Enquiry volume distribution across branches
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {reportData.enquiryDistribution.map((dist) => (
                  <div key={dist.branchId} className="flex flex-wrap items-center justify-between gap-4 p-4 border rounded-lg">
                    <div className="flex items-center gap-3">
                      <div className="h-3 w-3 bg-blue-500 rounded-full"></div>
                      <div>
                        <div className="font-medium">{dist.branchName}</div>
                        <div className="text-sm text-muted-foreground">
                          {dist.enquiryCount} enquiries
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-semibold">{dist.percentage}%</div>
                      <Progress value={dist.percentage} className="w-20 mt-1" />
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="insights" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Top Performing Branch</CardTitle>
                <CardDescription>
                  Branch with highest collections in the selected period
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="text-center">
                  <div className="text-2xl font-bold text-green-600">{reportData.topPerformingBranch}</div>
                  <div className="text-sm text-muted-foreground">Highest collections, then survey conversion rate</div>
                </div>
                {reportData.performance.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-sm font-medium">Collections Share</span>
                      <span className="font-semibold">
                        {revenueShare}%
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm font-medium">Conversion Rate</span>
                      <span className="font-semibold">
                        {topBranch?.conversionRate || 0}%
                      </span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Branch Insights</CardTitle>
                <CardDescription>
                  Strategic recommendations for branch optimization
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {averageConversion < 10 && (
                  <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg">
                    <p className="text-sm text-yellow-800">
                      ⚠️ Low average conversion rate. Consider reviewing enquiry quality and follow-up processes.
                    </p>
                  </div>
                )}
                {reportData.performance.some(b => b.totalEnquiries === 0) && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
                    <p className="text-sm text-red-800">
                      🚨 Some branches have no enquiries. Focus on marketing and lead generation.
                    </p>
                  </div>
                )}
                {reportData.performance.length > 1 && (
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                    <p className="text-sm text-blue-800">
                      💡 Share best practices from top-performing branches with underperforming ones.
                    </p>
                  </div>
                )}
                <div className="p-3 bg-green-50 border border-green-200 rounded-lg">
                  <p className="text-sm text-green-800">
                    ✅ Regular branch performance monitoring helps identify growth opportunities.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}