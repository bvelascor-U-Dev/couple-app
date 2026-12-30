import { TransactionType } from "../transactions/financial-transaction.model";
import { FinancialActivityType } from "./financial-activity-type.model";

export interface FinancialActivityFilters {
  coupleSpaceId: string,
  startDate: string,
  endDate: string,
  creatorId?: string,
  transactionType?: FinancialActivityType;
  categoryIds?: string[],
  subcategoryId?: string,
  isSmallExpense?: boolean,
}
