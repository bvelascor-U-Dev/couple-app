export type FinancialInvestmentScope = 'personal' | 'shared';

export type FinancialInvestmentStatus = 'active' | 'closed';

export type InvestmentFinancingStatus = 'not_financed' | 'open' | 'paid';

export interface FinancialInvestment {
  id: string;
  coupleSpaceId: string;
  createdBy: string;
  name: string;
  description: string | null;
  scope: FinancialInvestmentScope;
  currencyCode: string;
  startDate: string;
  financedAmount: string;
  financingStatus: InvestmentFinancingStatus;
  financingClosedAt: string | null;
  status: FinancialInvestmentStatus;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
