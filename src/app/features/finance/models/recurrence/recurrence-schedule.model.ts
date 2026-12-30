import { RecurrenceFrequencyUnit } from "./recurring-transaction.input";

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

  template: {
    amount: string;
  };
}
