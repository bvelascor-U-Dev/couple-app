import type { FinancialBudgetScope } from './financial-budget.model';
import type { ExpenseScope } from '../transactions/financial-transaction.model';

export type FinancialBudgetStatus = 'positive' | 'attention' | 'near_limit' | 'exceeded';

export interface FinancialBudgetProgress {
  budgetId: string;
  coupleSpaceId: string;
  createdBy: string;
  ownerId: string | null;
  scope: FinancialBudgetScope;
  month: string;
  categoryId: string | null;
  categoryName: string | null;
  expenseScopeFilter: ExpenseScope | null;
  onlySmallExpenses: boolean;
  currencyCode: string;
  amount: string;
  consumedAmount: string;
  currentMemberConsumed: string;
  partnerConsumed: string;
  remainingAmount: string;
  percentageUsed: string;
  budgetStatus: FinancialBudgetStatus;
}
