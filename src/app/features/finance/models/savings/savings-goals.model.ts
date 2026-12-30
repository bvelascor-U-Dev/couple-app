export type SavingsGoalScope = 'personal' | 'shared';

export type SavingsGoalVisibility = 'couple' | 'private';

export type SavingsGoalStatus = 'active' | 'completed' | 'archived';

export interface SavingsGoal {
  id: string;
  coupleSpaceId: string;
  createdBy: string;
  name: string;
  scope: SavingsGoalScope;
  visibility: SavingsGoalVisibility;
  targetAmount: string;
  currencyCode: string;
  targetDate: string | null;
  status: SavingsGoalStatus;
  createdAt: string;
  updatedAt: string;
}