export interface FinancialInvestmentProgress {
  investmentId: string;
  currencyCode: string;
  initialOwnCapital: string;
  initialFinancedAmount: string;
  initialInvestmentAmount: string;
  additionalCapital: string;
  loanPaymentsTotal: string;
  investmentCostsTotal: string;
  returnsTotal: string;
  recoveryBase: string;
  recoveredPercentage: string | null;
  remainingToRecover: string;
  netResult: string;
  surplus: string;
  elapsedMonths: number;
  averageMonthlyReturnPercentage: string | null;
  financingPaymentPercentage: string | null;
  futureReturnsRecorded: string;
  futurePaymentsRecorded: string;
}
