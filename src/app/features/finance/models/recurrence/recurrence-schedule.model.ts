import type { InvestmentTransactionLink } from '../investments/investment-transaction-link.model';
import type { RecurrenceFrequencyUnit } from './recurring-transaction.input';

export interface RecurrenceTransactionTemplate extends InvestmentTransactionLink {
  amount: string;
}

export interface RecurrenceSchedule {
  id: string;
  frequencyUnit: RecurrenceFrequencyUnit;
  intervalCount: number;
  weekDays: number[] | null;
  dayOfMonth: number | null;
  monthOfYear: number | null;
  startDate: string;
  endDate: string | null;
  isActive: boolean;

  template: RecurrenceTransactionTemplate;
}
