export interface SavingsContributionInput {
  goalId: string;
  amount: number;
  effectiveDate: string;
  concept?: string | null;
}

export type SavingsContributionUpdateInput = Omit<
  SavingsContributionInput,
  'goalId'
>;