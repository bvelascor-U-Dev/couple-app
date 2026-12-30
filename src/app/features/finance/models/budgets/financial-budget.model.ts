import type { ExpenseScope } from '../transactions/financial-transaction.model';

export type FinancialBudgetScope = 'personal' | 'shared';

export interface FinancialBudget {
  id: string;
  coupleSpaceId: string;
  createdBy: string;
  ownerId: string | null;
  scope: FinancialBudgetScope;
  amount: string;
  currencyCode: string;
  categoryId: string | null;
  expenseScopeFilter: ExpenseScope | null;
  onlySmallExpenses: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}
