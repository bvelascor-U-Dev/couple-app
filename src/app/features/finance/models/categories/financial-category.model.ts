import { TransactionType } from '../transactions/financial-transaction.model';

export interface FinancialCategory {
  id: string;
  name: string;
  transactionType: TransactionType;
  isActive: boolean;
  sortOrder: number;
}
