import type { SavingsWithdrawalDestination } from './savings-withdrawal.model';

interface SavingsWithdrawalValues {
  goalId: string;
  amount: number;
  effectiveDate: string;
  concept?: string | null;
}

export type SavingsWithdrawalInput = SavingsWithdrawalValues & SavingsWithdrawalDestination;

export type SavingsWithdrawalUpdateInput = Pick<
  SavingsWithdrawalValues,
  'amount' | 'effectiveDate' | 'concept'
>;
