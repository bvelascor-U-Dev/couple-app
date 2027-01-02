import type { FinancialTransaction } from '../transactions/financial-transaction.model';
import type { SavingsContribution } from '../savings/savings-contributions.model';
import type { SavingsGoalScope } from '../savings/savings-goals.model';

export interface FinancialTransactionActivity extends FinancialTransaction {
  entryType: 'transaction';
  categoryName: string;
  subcategoryName: string | null;
  recurrenceOccurrenceId: string | null;
  savingsFundedAmount?: string;
}

export interface SavingsContributionActivity extends SavingsContribution {
  entryType: 'savings_contribution';
  goalName: string;
  goalScope: SavingsGoalScope;
}

export type FinancialActivityItem =
  | FinancialTransactionActivity
  | SavingsContributionActivity;
