export type ExpenseAnalysisCategory = 'OFFICE_SUPPLIES' | 'TRAVEL' | 'UTILITIES' | 'MARKETING' | 'MEALS' | 'EQUIPMENT' | 'SOFTWARE' | 'OTHER';

export interface ExpenseAnalysisFilters {
  from: string;
  to: string;
  search?: string;
  category?: ExpenseAnalysisCategory;
  userId?: string;
  branchId?: string;
  sortBy: 'date' | 'amount' | 'category';
  sortOrder: 'asc' | 'desc';
}

export interface ExpenseMonth {
  month: string;
  amount: string;
  transactionCount: number;
}

export interface ExpenseTransaction {
  id: string;
  expenseDate: string;
  title: string;
  description: string;
  notes: string;
  category: ExpenseAnalysisCategory;
  categoryName: string;
  amount: string;
  recordedById: string;
  recordedByName: string;
  recorderBranchId: string | null;
  recorderBranchName: string;
}

export interface ExpenseAnalysisReport {
  filters: ExpenseAnalysisFilters;
  transactions: ExpenseTransaction[];
  summary: {
    totalExpenses: string;
    transactionCount: number;
    averageExpense: string;
    topCategory: string;
    categoryCount: number;
    recorderCount: number;
  };
  categories: {
    category: ExpenseAnalysisCategory;
    categoryName: string;
    amount: string;
    transactionCount: number;
    percentage: number;
    averageExpense: string;
    monthlyTrend: ExpenseMonth[];
  }[];
  recordedBy: {
    userId: string;
    userName: string;
    amount: string;
    transactionCount: number;
    percentage: number;
  }[];
  monthlyTrend: ExpenseMonth[];
  options: {
    categories: { id: ExpenseAnalysisCategory; name: string }[];
    users: { id: string; name: string }[];
    branches: { id: string; name: string }[];
  };
  csv: { filename: string; headers: string[]; rows: string[][] };
}
