export interface SavingsContribution {
  id: string;
  goalId: string;
  coupleSpaceId: string;
  createdBy: string;
  amount: string;
  currencyCode: string;
  effectiveDate: string;
  concept: string | null;
  recurrenceOccurrenceId: string | null;
  createdAt: string;
  updatedAt: string;
}