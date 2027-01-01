import type { FinancialTransactionInput } from '../transactions/financial-transaction.input';

export type RecurrenceFrequencyUnit = 
    | 'daily'
    | 'weekly'
    | 'semi_monthly'
    | 'monthly'
    | 'yearly';

export interface RecurringTransactionInput extends Omit<FinancialTransactionInput, 'effectiveDate'>{
  frequencyUnit: RecurrenceFrequencyUnit;
  intervalCount: number;
  startDate: string;
  endDate: string | null;
  weekDays: number[] | null;
  dayOfMonth: number | null;
}

export interface RecurringTransactionUpdateInput extends RecurringTransactionInput {
  /** Explicitly remove the inherited investment link when changing a series. */
  clearInvestment?: boolean;
}
