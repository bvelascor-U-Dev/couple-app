import { inject, Service } from '@angular/core';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import type { InvestmentCapitalKind } from '../models/investments/investment-capital-contribution.model';
import type { SavingsWithdrawal } from '../models/savings/savings-withdrawal.model';
import type {
  SavingsWithdrawalInput,
  SavingsWithdrawalUpdateInput,
} from '../models/savings/savings-withdrawal.input';

interface SavingsWithdrawalRow {
  id: string;
  goal_id: string;
  couple_space_id: string;
  created_by: string;
  amount: number | string;
  currency_code: string;
  effective_date: string;
  concept: string | null;
  financial_transaction_id: string | null;
  investment_id: string | null;
  investment_capital_kind: InvestmentCapitalKind | null;
  created_at: string;
  updated_at: string;
}

@Service()
export class FinancialSavingsWithdrawalService {
  private readonly supabase = inject(SUPABASE_CLIENT);
  private readonly authService = inject(AuthService);

  private mapSavingsWithdrawalRowToModel(row: SavingsWithdrawalRow): SavingsWithdrawal {
    const withdrawal = {
      id: row.id,
      goalId: row.goal_id,
      coupleSpaceId: row.couple_space_id,
      createdBy: row.created_by,
      amount: String(row.amount),
      currencyCode: row.currency_code,
      effectiveDate: row.effective_date,
      concept: row.concept,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };

    if (
      row.financial_transaction_id !== null
      && row.investment_id === null
      && row.investment_capital_kind === null
    ) {
      return {
        ...withdrawal,
        financialTransactionId: row.financial_transaction_id,
        investmentId: null,
        investmentCapitalKind: null,
      };
    }

    if (
      row.financial_transaction_id === null
      && row.investment_id !== null
      && (row.investment_capital_kind === 'initial' || row.investment_capital_kind === 'additional')
    ) {
      return {
        ...withdrawal,
        financialTransactionId: null,
        investmentId: row.investment_id,
        investmentCapitalKind: row.investment_capital_kind,
      };
    }

    throw new Error('A savings withdrawal must have exactly one valid expense or investment destination.');
  }

  public async getSavingsWithdrawals(goalId: string): Promise<SavingsWithdrawal[]> {
    this.authService.requireAuthenticatedUserId();

    const id = goalId?.trim();
    if (!id) {
      throw new Error('A savings goal identifier is required.');
    }

    const { data, error } = await this.supabase
      .from('savings_withdrawals')
      .select('*')
      .eq('goal_id', id)
      .order('effective_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      throw error;
    }

    const rows = (data ?? []) as SavingsWithdrawalRow[];
    return rows.map((row) => this.mapSavingsWithdrawalRowToModel(row));
  }

  public async createSavingsWithdrawal(input: SavingsWithdrawalInput): Promise<SavingsWithdrawal> {
    this.authService.requireAuthenticatedUserId();

    if (!input) {
      throw new Error('Savings withdrawal details are required.');
    }
    const goalId = input.goalId?.trim();
    if (!goalId) {
      throw new Error('A savings goal identifier is required.');
    }
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Withdrawal amount must be a positive finite number.');
    }

    const effectiveDate = input.effectiveDate?.trim() || '';
    const parsedDate = new Date(`${effectiveDate}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)
      || !Number.isFinite(parsedDate.getTime())
      || parsedDate.toISOString().slice(0, 10) !== effectiveDate
    ) {
      throw new Error('A valid withdrawal effective date in YYYY-MM-DD format is required.');
    }

    const concept = input.concept?.trim() || null;
    if (concept !== null && concept.length > 180) {
      throw new Error('Withdrawal concept cannot exceed 180 characters.');
    }

    const financialTransactionId = input.financialTransactionId?.trim() || null;
    const investmentId = input.investmentId?.trim() || null;
    const isExpenseDestination = financialTransactionId !== null
      && investmentId === null
      && input.investmentCapitalKind === null;
    const isInvestmentDestination = financialTransactionId === null
      && investmentId !== null
      && (input.investmentCapitalKind === 'initial' || input.investmentCapitalKind === 'additional');

    if (!isExpenseDestination && !isInvestmentDestination) {
      throw new Error('A savings withdrawal must have exactly one valid expense or investment destination.');
    }

    const { data, error } = await this.supabase
      .from('savings_withdrawals')
      .insert({
        goal_id: goalId,
        amount: input.amount,
        effective_date: effectiveDate,
        concept,
        financial_transaction_id: financialTransactionId,
        investment_id: investmentId,
        investment_capital_kind: input.investmentCapitalKind,
      })
      .select('*')
      .single();

    if (error) {
      throw error;
    }
    if (!data) {
      throw new Error('Savings withdrawal creation did not return a record.');
    }

    return this.mapSavingsWithdrawalRowToModel(data as SavingsWithdrawalRow);
  }

  public async updateSavingsWithdrawal(
    withdrawalId: string,
    input: SavingsWithdrawalUpdateInput,
  ): Promise<SavingsWithdrawal> {
    const userId = this.authService.requireAuthenticatedUserId();

    const id = withdrawalId?.trim();
    if (!id) {
      throw new Error('A savings withdrawal identifier is required.');
    }
    if (!input) {
      throw new Error('Savings withdrawal details are required.');
    }
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Withdrawal amount must be a positive finite number.');
    }

    const effectiveDate = input.effectiveDate?.trim() || '';
    const parsedDate = new Date(`${effectiveDate}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)
      || !Number.isFinite(parsedDate.getTime())
      || parsedDate.toISOString().slice(0, 10) !== effectiveDate
    ) {
      throw new Error('A valid withdrawal effective date in YYYY-MM-DD format is required.');
    }

    const concept = input.concept?.trim() || null;
    if (concept !== null && concept.length > 180) {
      throw new Error('Withdrawal concept cannot exceed 180 characters.');
    }

    const { data, error } = await this.supabase
      .from('savings_withdrawals')
      .update({
        amount: input.amount,
        effective_date: effectiveDate,
        concept,
      })
      .eq('id', id)
      .eq('created_by', userId)
      .select('*')
      .single();

    if (error) {
      throw error;
    }
    if (!data) {
      throw new Error('Savings withdrawal update did not return a record.');
    }

    return this.mapSavingsWithdrawalRowToModel(data as SavingsWithdrawalRow);
  }

  public async deleteSavingsWithdrawal(withdrawalId: string): Promise<void> {
    const userId = this.authService.requireAuthenticatedUserId();

    const id = withdrawalId?.trim();
    if (!id) {
      throw new Error('A savings withdrawal identifier is required.');
    }

    const { data, error } = await this.supabase
      .from('savings_withdrawals')
      .delete()
      .eq('id', id)
      .eq('created_by', userId)
      .select('id')
      .single();

    if (error) {
      throw error;
    }
    if (!data) {
      throw new Error('Savings withdrawal deletion did not return a record.');
    }
  }

  public async getSavingsWithdrawalsByTransaction(
    transactionId: string,
  ): Promise<SavingsWithdrawal[]> {
    this.authService.requireAuthenticatedUserId();

    const id = transactionId?.trim();
    if (!id) {
      throw new Error('A financial transaction identifier is required.');
    }

    const { data, error } = await this.supabase
      .from('savings_withdrawals')
      .select('*')
      .eq('financial_transaction_id', id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      throw error;
    }

    const rows = (data ?? []) as SavingsWithdrawalRow[];
    return rows.map((row) => this.mapSavingsWithdrawalRowToModel(row));
  }

  public async getSavingsWithdrawalsByInvestment(investmentId: string): Promise<SavingsWithdrawal[]> {
    this.authService.requireAuthenticatedUserId();
    const id = investmentId?.trim();
    if (!id) throw new Error('An investment identifier is required.');

    const { data, error } = await this.supabase
      .from('savings_withdrawals')
      .select('*')
      .eq('investment_id', id)
      .order('effective_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) throw error;

    return ((data ?? []) as SavingsWithdrawalRow[])
      .map((row) => this.mapSavingsWithdrawalRowToModel(row));
  }
}
