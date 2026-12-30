import type { RecurrenceFrequencyUnit } from '../recurrence/recurring-transaction.input';
import type { SavingsContributionInput } from './savings-contribution-input.model';

export interface RecurringSavingsContributionInput
  extends Omit<SavingsContributionInput, 'effectiveDate'> {
  frequencyUnit: RecurrenceFrequencyUnit;
  intervalCount: number;
  startDate: string;
  endDate: string | null;
  weekDays: number[] | null;
}

export type RecurringSavingsContributionUpdateInput = Omit<
  RecurringSavingsContributionInput,
  'goalId'
>;