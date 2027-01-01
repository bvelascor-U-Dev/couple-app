export type InvestmentCapitalKind = 'initial' | 'additional';

export interface InvestmentCapitalContribution {
  id: string;
  investmentId: string;
  coupleSpaceId: string;
  createdBy: string;
  capitalKind: InvestmentCapitalKind;
  amount: string;
  currencyCode: string;
  effectiveDate: string;
  concept: string | null;
  createdAt: string;
  updatedAt: string;
}
