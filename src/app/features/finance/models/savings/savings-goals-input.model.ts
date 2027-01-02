import {
  SavingsGoalScope,
  SavingsGoalStatus,
  SavingsGoalVisibility,
} from './savings-goals.model';

export interface SavingsGoalsInput {
  name: string;
  scope: SavingsGoalScope;
  visibility: SavingsGoalVisibility;
  targetAmount: number;
  targetDate: string | null;
  status: SavingsGoalStatus;
  openingAmount?: number;
  openingDate?: string;
}

export type SavingsGoalsUpdateInput = Omit<
  SavingsGoalsInput,
  'scope' | 'openingAmount' | 'openingDate'
>;