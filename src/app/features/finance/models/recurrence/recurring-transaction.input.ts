import { FinancialTransactionInput } from "../transactions/financial-transaction.input";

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
