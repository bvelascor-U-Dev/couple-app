import { SavingsGoalScope, SavingsGoalStatus, SavingsGoalVisibility } from "./savings-goals.model";

export interface SavingsGoalsInput {
  name: string;
  scope: SavingsGoalScope;
  visibility: SavingsGoalVisibility;
  targetAmount: number;
  targetDate: string | null;
  status: SavingsGoalStatus;
}

export type SavingsGoalsUpdateInput = Omit<SavingsGoalsInput, 'scope'>;