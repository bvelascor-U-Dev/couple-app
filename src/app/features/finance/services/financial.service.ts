import { inject, Service } from '@angular/core';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { FinancialTransaction, TransactionType } from '../models/transactions/financial-transaction.model';
import { FinancialTransactionInput } from '../models/transactions/financial-transaction.input';
import { FinancialActivityItem, FinancialTransactionActivity } from '../models/activity/financial-activity-item.model';
import { FinancialActivityQuery } from '../models/activity/financial-activity-query.model';
import { FinancialActivityFilters } from '../models/activity/financial-activity-filters.model';
import { FinancialActivitySummary } from '../models/activity/financial-activity-summary.model';
import { FinancialActivityResult } from '../models/activity/financial-activity-result.model';
import type { InvestmentEntryType } from '../models/investments/investment-transaction-link.model';
import type {
  SavingsFundedExpenseInput,
  SavingsFundedExpenseUpdateInput,
} from '../models/transactions/savings-funded-expense.input';

interface FinancialTransactionRow {
  id: string;
  couple_space_id: string;
  created_by: string;
  transaction_type: TransactionType;
  category_id: string;
  subcategory_id: string | null;
  amount: number | string;
  currency_code: string;
  effective_date: string;
  concept: string | null;
  expense_scope: FinancialTransaction['expenseScope'];
  is_small_expense: boolean;
  investment_id: string | null;
  investment_entry_type: InvestmentEntryType | null;
  created_at: string;
  updated_at: string;
}

interface FinancialActivityRow {
  entry_type: 'transaction' | 'savings_contribution';
  movement_type: 'income' | 'expense' | 'saving';

  id: string;
  couple_space_id: string;
  created_by: string;
  amount: number | string;
  currency_code: string;
  effective_date: string;
  concept: string | null;

  category_id: string | null;
  category_name: string | null;
  subcategory_id: string | null;
  subcategory_name: string | null;
  expense_scope: FinancialTransaction['expenseScope'];
  is_small_expense: boolean | null;
  investment_id: string | null;
  investment_entry_type: InvestmentEntryType | null;
  savings_funded_amount: number | string;

  goal_id: string | null;
  goal_name: string | null;
  goal_scope: 'personal' | 'shared' | null;

  recurrence_occurrence_id: string | null;
  created_at: string;
  updated_at: string;
}

interface FinancialActivitySummaryRow {
  income_total: string;
  expense_total: string;
  savings_total: number | string;
  balance: string;
}

@Service()
export class FinancialService {
  private readonly supabase = inject(SUPABASE_CLIENT);

  private readonly authService = inject(AuthService);

  public async createTransaction(
    transactionInput: FinancialTransactionInput,
  ): Promise<FinancialTransaction> {
    this.authService.requireAuthenticatedUserId();

    const { data, error } = await this.supabase
      .from('financial_transactions')
      .insert({
        transaction_type: transactionInput.transactionType,
        category_id: transactionInput.categoryId,
        subcategory_id: transactionInput.subcategoryId ?? null,
        amount: transactionInput.amount,
        effective_date: transactionInput.effectiveDate,
        concept: transactionInput.concept ?? null,
        expense_scope: transactionInput.expenseScope ?? null,
        is_small_expense: transactionInput.isSmallExpense ?? false,
        investment_id: transactionInput.investmentId ?? null,
        investment_entry_type: transactionInput.investmentEntryType ?? null,
      })
      .select(
        'id,couple_space_id,created_by,transaction_type,category_id,subcategory_id,amount,currency_code,effective_date,concept,expense_scope,is_small_expense,investment_id,investment_entry_type,created_at,updated_at',
      )
      .single();

    if (error) {
      throw error;
    }
    if (!data) {
      throw new Error('Transaction creation did not return a record.');
    }

    return this.mapFinancialTransaction(data as FinancialTransactionRow);
  }

  public async getFinancialActivity(
    query: FinancialActivityQuery,
  ): Promise<FinancialActivityResult> {
    this.authService.requireAuthenticatedUserId();

    if (!query.coupleSpaceId || !query.startDate || !query.endDate) {
      throw new Error('A couple space and date range are required.');
    }

    if (!Number.isInteger(query.page) || query.page < 1) {
      throw new Error('The page must be greater than zero.');
    }

    if (!Number.isInteger(query.pageSize) || query.pageSize < 1) {
      throw new Error('The page size must be greater than zero.');
    }
    const from = (query.page - 1) * query.pageSize;
    const to = query.page * query.pageSize - 1;

    let activityQuery = this.supabase
      .from('financial_activity_feed')
      .select('*', { count: 'exact' })
      .eq('couple_space_id', query.coupleSpaceId)
      .gte('effective_date', query.startDate)
      .lte('effective_date', query.endDate)
      .order('effective_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .order('entry_type', { ascending: false })
      .range(from, to);

    const equalityFilters = [
      ['created_by', query.creatorId],
      ['movement_type', query.transactionType],
      ['subcategory_id', query.subcategoryId],
      ['is_small_expense', query.isSmallExpense],
    ] as const;

    for (const [column, value] of equalityFilters) {
      if (value !== undefined) {
        activityQuery = activityQuery.eq(column, value);
      }
    }

    if (query.categoryIds && query.categoryIds.length > 0) {
      activityQuery = activityQuery.in('category_id', query.categoryIds);
    }

    const { data, error, count } = await activityQuery;
    if (error) {
      throw error;
    }

    const financialItems = (data ?? []) as unknown as FinancialActivityRow[];

    const items = financialItems.map((item) => {
      return this.mapFinancialActivityItem(item);
    });

    return {
      items: items,
      totalCount: count ?? 0,
    };
  }

  public async getInvestmentActivity(investmentId: string): Promise<FinancialTransactionActivity[]> {
    this.authService.requireAuthenticatedUserId();

    const id = investmentId?.trim();
    if (!id) {
      throw new Error('An investment identifier is required.');
    }

    const pageSize = 500;
    const items: FinancialTransactionActivity[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await this.supabase
        .from('financial_activity_feed')
        .select('*')
        .eq('investment_id', id)
        .eq('entry_type', 'transaction')
        .order('effective_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + pageSize - 1);

      if (error) throw error;
      const rows = (data ?? []) as FinancialActivityRow[];
      for (const row of rows) {
        const item = this.mapFinancialActivityItem(row);
        if (item.entryType !== 'transaction') {
          throw new Error('Investment activity must contain transactions only.');
        }
        items.push(item);
      }
      if (rows.length < pageSize) break;
    }

    return items;
  }

  private mapFinancialTransaction(row: FinancialTransactionRow): FinancialTransaction {
    return {
      id: row.id,
      coupleSpaceId: row.couple_space_id,
      createdBy: row.created_by,
      transactionType: row.transaction_type,
      categoryId: row.category_id,
      subcategoryId: row.subcategory_id,
      amount: String(row.amount),
      currencyCode: row.currency_code,
      effectiveDate: row.effective_date,
      concept: row.concept,
      expenseScope: row.expense_scope,
      isSmallExpense: row.is_small_expense,
      investmentId: row.investment_id,
      investmentEntryType: row.investment_entry_type,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapFinancialActivityItem(row: FinancialActivityRow): FinancialActivityItem {
    const common = {
      id: row.id,
      coupleSpaceId: row.couple_space_id,
      createdBy: row.created_by,
      amount: String(row.amount),
      currencyCode: row.currency_code,
      effectiveDate: row.effective_date,
      concept: row.concept,
      recurrenceOccurrenceId: row.recurrence_occurrence_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };

    if (row.entry_type === 'savings_contribution') {
      if (!row.goal_id || !row.goal_name || !row.goal_scope) {
        throw new Error('The savings activity is missing its goal information.');
      }

      return {
        ...common,
        entryType: 'savings_contribution',
        goalId: row.goal_id,
        goalName: row.goal_name,
        goalScope: row.goal_scope,
      };
    }

    if (
      (row.movement_type !== 'income' && row.movement_type !== 'expense') ||
      !row.category_id ||
      !row.category_name ||
      row.is_small_expense === null
    ) {
      throw new Error('The transaction activity is missing required information.');
    }

    return {
      ...common,
      entryType: 'transaction',
      transactionType: row.movement_type,
      categoryId: row.category_id,
      categoryName: row.category_name,
      subcategoryId: row.subcategory_id,
      subcategoryName: row.subcategory_name,
      expenseScope: row.expense_scope,
      isSmallExpense: row.is_small_expense,
      investmentId: row.investment_id,
      investmentEntryType: row.investment_entry_type,
      savingsFundedAmount: String(row.savings_funded_amount),
    };
  }

  public async getFinancialActivitySummary(
    filters: FinancialActivityFilters,
  ): Promise<FinancialActivitySummary> {
    this.authService.requireAuthenticatedUserId();

    if (!filters.coupleSpaceId || !filters.startDate || !filters.endDate) {
      throw new Error('A couple space and date range are required.');
    }

    const { data, error } = await this.supabase
      .rpc('get_financial_activity_summary', {
        p_couple_space_id: filters.coupleSpaceId,
        p_start_date: filters.startDate,
        p_end_date: filters.endDate,
        p_creator_id: filters.creatorId ?? null,
        p_transaction_type: filters.transactionType ?? null,
        p_category_ids: filters.categoryIds ?? null,
        p_subcategory_id: filters.subcategoryId ?? null,
        p_is_small_expense: filters.isSmallExpense ?? null,
      })
      .single();

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Financial activity summary did not return a record.');
    }

    const financialSummary = data as FinancialActivitySummaryRow;
    return {
      incomeTotal: String(financialSummary.income_total),
      expenseTotal: String(financialSummary.expense_total),
      savingsTotal: String(financialSummary.savings_total),
      balance: String(financialSummary.balance),
    };
  }

  public async updateTransaction(
    transactionId: string,
    transactionInput: FinancialTransactionInput,
  ): Promise<FinancialTransaction> {
    const userId = this.authService.requireAuthenticatedUserId();

    const updates: Partial<FinancialTransactionRow> = {
      transaction_type: transactionInput.transactionType,
      category_id: transactionInput.categoryId,
      subcategory_id: transactionInput.subcategoryId ?? null,
      amount: transactionInput.amount,
      effective_date: transactionInput.effectiveDate,
      concept: transactionInput.concept ?? null,
      expense_scope: transactionInput.expenseScope ?? null,
      is_small_expense: transactionInput.isSmallExpense ?? false,
    };

    const changesInvestmentLink = transactionInput.investmentId !== undefined
      || transactionInput.investmentEntryType !== undefined;

    if (changesInvestmentLink) {
      if (
        transactionInput.investmentId === undefined
        || transactionInput.investmentEntryType === undefined
      ) {
        throw new Error('Both investment fields must be supplied together.');
      }

      const investmentId = transactionInput.investmentId === null
        ? null
        : transactionInput.investmentId.trim();
      const investmentEntryType = transactionInput.investmentEntryType;
      const removesInvestmentLink = investmentId === null && investmentEntryType === null;
      const validEntryType = (
        transactionInput.transactionType === 'income' && investmentEntryType === 'return'
      ) || (
        transactionInput.transactionType === 'expense'
        && (investmentEntryType === 'loan_payment' || investmentEntryType === 'cost')
      );

      if (!removesInvestmentLink && (!investmentId || !validEntryType)) {
        throw new Error('A valid investment and an entry type matching the transaction are required.');
      }

      updates.investment_id = investmentId;
      updates.investment_entry_type = investmentEntryType;
    }

    const { data, error } = await this.supabase
      .from('financial_transactions')
      .update(updates)
      .eq('created_by', userId)
      .eq('id', transactionId)
      .select(
        'id,couple_space_id,created_by,transaction_type,category_id,subcategory_id,amount,currency_code,effective_date,concept,expense_scope,is_small_expense,investment_id,investment_entry_type,created_at,updated_at',
      )
      .single();

    if (error) {
      throw error;
    }
    if (!data) {
      throw new Error('Transaction update did not return a record.');
    }
    return this.mapFinancialTransaction(data as FinancialTransactionRow);
  }

  public async deleteTransaction(transactionId: string): Promise<void> {
    const userId = this.authService.requireAuthenticatedUserId();

    if (!transactionId.trim()) {
      throw new Error('A transaction identifier is required.');
    }

    const { data, error } = await this.supabase
      .from('financial_transactions')
      .delete()
      .eq('id', transactionId)
      .eq('created_by', userId)
      .select('id')
      .single();

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Transaction deletion did not return a record.');
    }
  }

  public async createSavingsFundedExpense(
    input: SavingsFundedExpenseInput,
  ): Promise<FinancialTransaction> {
    this.authService.requireAuthenticatedUserId();

    if (!input) {
      throw new Error('Savings-funded expense details are required.');
    }
    const goalId = input.savingsGoalId?.trim();
    const categoryId = input.categoryId?.trim();
    if (!goalId || !categoryId) {
      throw new Error('A savings goal and an expense category are required.');
    }
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Expense amount must be a positive finite number.');
    }
    if (
      !Number.isFinite(input.savingsAmount)
      || input.savingsAmount <= 0
      || input.savingsAmount > input.amount
    ) {
      throw new Error('Savings funding must be positive, finite and cannot exceed the expense amount.');
    }

    const effectiveDate = input.effectiveDate?.trim() || '';
    const parsedDate = new Date(`${effectiveDate}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)
      || !Number.isFinite(parsedDate.getTime())
      || parsedDate.toISOString().slice(0, 10) !== effectiveDate
    ) {
      throw new Error('A valid expense effective date in YYYY-MM-DD format is required.');
    }
    const concept = input.concept?.trim() || null;
    if (concept !== null && concept.length > 180) {
      throw new Error('Expense concept cannot exceed 180 characters.');
    }

    const investmentId = input.investmentId?.trim() || null;
    const investmentEntryType = input.investmentEntryType ?? null;
    if (
      (investmentId === null) !== (investmentEntryType === null)
      || (investmentEntryType !== null
        && investmentEntryType !== 'loan_payment' && investmentEntryType !== 'cost')
    ) {
      throw new Error('An investment and a valid expense entry type must be supplied together.');
    }

    const { data, error } = await this.supabase
      .rpc('create_savings_funded_expense', {
        p_goal_id: goalId,
        p_category_id: categoryId,
        p_amount: input.amount,
        p_savings_amount: input.savingsAmount,
        p_effective_date: effectiveDate,
        p_subcategory_id: input.subcategoryId?.trim() || null,
        p_concept: concept,
        p_expense_scope: input.expenseScope ?? 'personal',
        p_is_small_expense: input.isSmallExpense ?? false,
        p_investment_id: investmentId,
        p_investment_entry_type: investmentEntryType,
      })
      .select('*')
      .single();

    if (error) {
      throw error;
    }
    if (!data) {
      throw new Error('Savings-funded expense creation did not return a record.');
    }

    return this.mapFinancialTransaction(data as FinancialTransactionRow);
  }

  public async updateSavingsFundedExpense(
    transactionId: string,
    input: SavingsFundedExpenseUpdateInput,
  ): Promise<FinancialTransaction> {
    this.authService.requireAuthenticatedUserId();

    const id = transactionId?.trim();
    if (!id) {
      throw new Error('A transaction identifier is required.');
    }
    if (!input) {
      throw new Error('Savings-funded expense details are required.');
    }
    const categoryId = input.categoryId?.trim();
    if (!categoryId) {
      throw new Error('An expense category is required.');
    }
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Expense amount must be a positive finite number.');
    }
    if (
      !Number.isFinite(input.savingsAmount)
      || input.savingsAmount < 0
      || input.savingsAmount > input.amount
    ) {
      throw new Error('Savings funding must be non-negative, finite and cannot exceed the expense amount.');
    }
    const goalId = input.savingsGoalId?.trim() || null;
    if ((goalId !== null) !== (input.savingsAmount > 0)) {
      throw new Error('Supply a savings goal with positive funding, or no goal with zero funding.');
    }

    const effectiveDate = input.effectiveDate?.trim() || '';
    const parsedDate = new Date(`${effectiveDate}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)
      || !Number.isFinite(parsedDate.getTime())
      || parsedDate.toISOString().slice(0, 10) !== effectiveDate
    ) {
      throw new Error('A valid expense effective date in YYYY-MM-DD format is required.');
    }
    const concept = input.concept?.trim() || null;
    if (concept !== null && concept.length > 180) {
      throw new Error('Expense concept cannot exceed 180 characters.');
    }

    const investmentId = input.investmentId?.trim() || null;
    const investmentEntryType = input.investmentEntryType ?? null;
    if (
      (investmentId === null) !== (investmentEntryType === null)
      || (investmentEntryType !== null
        && investmentEntryType !== 'loan_payment' && investmentEntryType !== 'cost')
    ) {
      throw new Error('An investment and a valid expense entry type must be supplied together.');
    }

    const { data, error } = await this.supabase
      .rpc('update_savings_funded_expense', {
        p_transaction_id: id,
        p_category_id: categoryId,
        p_amount: input.amount,
        p_effective_date: effectiveDate,
        p_savings_goal_id: goalId,
        p_savings_amount: input.savingsAmount,
        p_subcategory_id: input.subcategoryId?.trim() || null,
        p_concept: concept,
        p_expense_scope: input.expenseScope ?? 'personal',
        p_is_small_expense: input.isSmallExpense ?? false,
        p_investment_id: investmentId,
        p_investment_entry_type: investmentEntryType,
      })
      .select('*')
      .single();

    if (error) {
      throw error;
    }
    if (!data) {
      throw new Error('Savings-funded expense update did not return a record.');
    }

    return this.mapFinancialTransaction(data as FinancialTransactionRow);
  }
}
