import type { RecurrenceSchedule } from '../recurrence/recurrence-schedule.model';

export interface SavingsRecurrenceSchedule extends RecurrenceSchedule {
  selectedDate: string;
  template: {
    goalId: string;
    amount: string;
    currencyCode: string;
    concept: string | null;
  };
}
