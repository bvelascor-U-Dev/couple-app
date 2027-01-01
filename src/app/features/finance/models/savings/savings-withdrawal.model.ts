import type { InvestmentCapitalKind } from '../investments/investment-capital-contribution.model';

export type SavingsWithdrawalDestination =
  | {
      financialTransactionId: string;
      investmentId: null;
      investmentCapitalKind: null;
    }
  | {
      financialTransactionId: null;
      investmentId: string;
      investmentCapitalKind: InvestmentCapitalKind;
    };

interface SavingsWithdrawalRecord {
  id: string;
  goalId: string;
  coupleSpaceId: string;
  createdBy: string;
  amount: string;
  currencyCode: string;
  effectiveDate: string;
  concept: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SavingsWithdrawal = SavingsWithdrawalRecord & SavingsWithdrawalDestination;
