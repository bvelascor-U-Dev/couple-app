import type { FinancialBudgetScope } from './financial-budget.model';
import type { ExpenseScope } from '../transactions/financial-transaction.model';

export interface FinancialBudgetInput {
  scope: FinancialBudgetScope;
  amount: number;
  categoryId: string | null;
  expenseScopeFilter: ExpenseScope | null;
  onlySmallExpenses: boolean;
  isActive: boolean;
}

export type FinancialBudgetUpdateInput = Omit<FinancialBudgetInput, 'scope'>;
