export interface FinancialActivitySummary {
  incomeTotal: string,
  expenseTotal: string,
  savingsTotal: string,
  /** Income - expenses - savings + savings funding of the filtered expenses. */
  balance: string,
}
