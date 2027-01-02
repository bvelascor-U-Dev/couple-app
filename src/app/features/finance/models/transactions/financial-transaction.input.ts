import type { InvestmentTransactionLink } from '../investments/investment-transaction-link.model';
import type { ExpenseScope, TransactionType } from './financial-transaction.model';

export interface FinancialTransactionInput extends InvestmentTransactionLink {
  transactionType: TransactionType;
  categoryId: string;
  subcategoryId?: string | null;
  amount: number;
  effectiveDate: string;
  concept?: string | null;
  expenseScope?: ExpenseScope | null;
  isSmallExpense?: boolean;
}
