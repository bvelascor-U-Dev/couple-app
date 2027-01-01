export type InvestmentEntryType = 'return' | 'loan_payment' | 'cost';

export interface InvestmentTransactionLink {
  investmentId?: string | null;
  investmentEntryType?: InvestmentEntryType | null;
}
