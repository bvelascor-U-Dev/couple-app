import { FinancialActivityDateRange } from './financial-activity-date-range.model';
import { TransactionType } from '../transactions/financial-transaction.model';
import { FinancialActivityType } from './financial-activity-type.model';

export type FinancialMemberView = 'both' | 'me' | 'partner';

export interface FinancialFilterSelection {
  memberView: FinancialMemberView;
  transactionType?: FinancialActivityType;
  categoryIds?: string[];
  isSmallExpense?: boolean;
  dateRange: FinancialActivityDateRange;
}
