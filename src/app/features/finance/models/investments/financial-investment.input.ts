import type { FinancialInvestmentScope } from './financial-investment.model';

export interface FinancialInvestmentInput {
  name: string;
  description: string | null;
  scope: FinancialInvestmentScope;
  startDate: string;
  ownAmount: number;
  financedAmount: number;
  savingsGoalId: string | null;
  savingsAmount: number;
}

export type FinancialInvestmentUpdateInput = Pick<
  FinancialInvestmentInput,
  'name' | 'description' | 'startDate'
>;
