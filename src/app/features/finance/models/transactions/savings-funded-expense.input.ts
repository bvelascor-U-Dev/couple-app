import type { InvestmentEntryType } from '../investments/investment-transaction-link.model';
import type { FinancialTransactionInput } from './financial-transaction.input';

/** The expense RPC fixes transactionType to expense and saves its withdrawal atomically. */
export interface SavingsFundedExpenseInput
  extends Omit<FinancialTransactionInput, 'transactionType' | 'investmentEntryType'> {
  savingsGoalId: string;
  savingsAmount: number;
  investmentEntryType?: Exclude<InvestmentEntryType, 'return'> | null;
}

export interface SavingsFundedExpenseUpdateInput
  extends Omit<SavingsFundedExpenseInput, 'savingsGoalId'> {
  savingsGoalId: string | null;
}
