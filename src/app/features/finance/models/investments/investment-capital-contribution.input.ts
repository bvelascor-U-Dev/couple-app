import type { InvestmentCapitalKind } from './investment-capital-contribution.model';

export interface InvestmentCapitalContributionInput {
  investmentId: string;
  capitalKind: InvestmentCapitalKind;
  amount: number;
  effectiveDate: string;
  concept?: string | null;
}

export type InvestmentCapitalContributionUpdateInput = Omit<
  InvestmentCapitalContributionInput,
  'investmentId' | 'capitalKind'
>;
