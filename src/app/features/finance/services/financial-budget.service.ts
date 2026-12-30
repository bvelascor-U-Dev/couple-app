import { inject, Service } from '@angular/core';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import type { FinancialBudget, FinancialBudgetScope } from '../models/budgets/financial-budget.model';
import type { ExpenseScope } from '../models/transactions/financial-transaction.model';
import type { FinancialBudgetInput, FinancialBudgetUpdateInput } from '../models/budgets/financial-budget.input';
import type { FinancialBudgetProgress, FinancialBudgetStatus } from '../models/budgets/financial-budget-progress.model';

interface FinancialBudgetRow {
  id: string;
  couple_space_id: string;
  created_by: string;
  owner_id: string | null;
  scope: FinancialBudgetScope;
  amount: string;
  currency_code: string;
  category_id: string | null;
  expense_scope_filter: ExpenseScope | null;
  only_small_expenses: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface FinancialBudgetProgressRow {
  budget_id: string;
  couple_space_id: string;
  created_by: string;
  owner_id: string | null;
  scope: FinancialBudgetScope;
  month: string;
  category_id: string | null;
  category_name: string | null;
  expense_scope_filter: ExpenseScope | null;
  only_small_expenses: boolean;
  currency_code: string;
  amount: string;
  consumed_amount: string;
  current_member_consumed: string;
  partner_consumed: string;
  remaining_amount: string;
  percentage_used: string;
  budget_status: FinancialBudgetStatus;
}

@Service()
export class FinancialBudgetService {
  private readonly supabase = inject(SUPABASE_CLIENT);
  private readonly authService = inject(AuthService);

  private mapBudgetRowToBudget(row: FinancialBudgetRow): FinancialBudget {
    return {
      id: row.id,
      coupleSpaceId: row.couple_space_id,
      createdBy: row.created_by,
      ownerId: row.owner_id,
      scope: row.scope,
      amount: row.amount,
      currencyCode: row.currency_code,
      categoryId: row.category_id,
      expenseScopeFilter: row.expense_scope_filter,
      onlySmallExpenses: row.only_small_expenses,
      isActive: row.is_active,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  private mapBudgetProgressRowToProgress(row: FinancialBudgetProgressRow): FinancialBudgetProgress {
    return {
      budgetId: row.budget_id,
      coupleSpaceId: row.couple_space_id,
      createdBy: row.created_by,
      ownerId: row.owner_id,
      scope: row.scope,
      month: row.month,
      categoryId: row.category_id,
      categoryName: row.category_name,
      expenseScopeFilter: row.expense_scope_filter,
      onlySmallExpenses: row.only_small_expenses,
      currencyCode: row.currency_code,
      amount: row.amount,
      consumedAmount: row.consumed_amount,
      currentMemberConsumed: row.current_member_consumed,
      partnerConsumed: row.partner_consumed,
      remainingAmount: row.remaining_amount,
      percentageUsed: row.percentage_used,
      budgetStatus: row.budget_status,
    };
  }

  public async getBudgets(coupleSpaceId:string): Promise<FinancialBudget[]> {
    this.authService.requireAuthenticatedUserId();

    if (!coupleSpaceId) {
      throw new Error('Couple space ID is required to fetch budgets.');
    }

    const { data, error } = await this.supabase
      .from('financial_budgets')
      .select('*')
      .eq('couple_space_id', coupleSpaceId)
      .order('is_active', { ascending: false })
      .order('amount', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      throw error;
    }

    if(!data || data.length === 0) {
      return [];
    }

    const rows = (data as FinancialBudgetRow[]);

    return rows.map((row) => this.mapBudgetRowToBudget(row));
  }

  public async createBudget(budgetInput: FinancialBudgetInput): Promise<FinancialBudget> {
    this.authService.requireAuthenticatedUserId();

    if (!Number.isFinite(budgetInput.amount) || budgetInput.amount <= 0) {
      throw new Error('The budget amount must be a positive finite number.');
    }

    if (budgetInput.scope !== 'personal' && budgetInput.scope !== 'shared') {
      throw new Error('A valid budget scope is required.');
    }

    const { data, error } = await this.supabase
      .from('financial_budgets')
      .insert({ scope: budgetInput.scope,
                amount: budgetInput.amount,
                category_id: budgetInput.categoryId,
                expense_scope_filter: budgetInput.expenseScopeFilter,
                only_small_expenses: budgetInput.onlySmallExpenses,
                is_active: budgetInput.isActive
              })
      .select('*')
      .single();

    if (error) {
      throw error;
    }
    
    if(!data) {
      throw new Error('Failed to create budget.');
    }

    return this.mapBudgetRowToBudget(data as FinancialBudgetRow);
  }

  public async updateBudget(budgetId: string, budgetInput: FinancialBudgetUpdateInput): Promise<FinancialBudget> {
    this.authService.requireAuthenticatedUserId();

    if (!budgetId.trim()) {
      throw new Error('A budget identifier is required.');
    }

    if (!Number.isFinite(budgetInput.amount) || budgetInput.amount <= 0) {
      throw new Error('The budget amount must be a positive finite number.');
    }

    const { data, error } = await this.supabase
      .from('financial_budgets')
      .update({ amount: budgetInput.amount,
                category_id: budgetInput.categoryId,
                expense_scope_filter: budgetInput.expenseScopeFilter,
                only_small_expenses: budgetInput.onlySmallExpenses,
                is_active: budgetInput.isActive
              })
      .eq('id', budgetId)
      .select('*')
      .single();

    if (error) {
      throw error;
    }

    if(!data) {
      throw new Error('Failed to update budget.');
    }

    return this.mapBudgetRowToBudget(data as FinancialBudgetRow);
  }

  public async deleteBudget(budgetId: string): Promise<void> {
    this.authService.requireAuthenticatedUserId();

    if (!budgetId.trim()) {
      throw new Error('A budget identifier is required.');
    }

    const { data, error } = await this.supabase
      .from('financial_budgets')
      .delete()
      .eq('id', budgetId)
      .select('id')
      .single();

    if (error) {
      throw error;
    }

    if(!data) {
      throw new Error('Failed to delete budget.');
    }
  }

  public async getMonthlyBudgetProgress(coupleSpaceId: string, month: string): Promise<FinancialBudgetProgress[]> {
    this.authService.requireAuthenticatedUserId();

    if (!coupleSpaceId.trim()) {
      throw new Error('A couple space identifier is required.');
    }
    
    const { data, error } = await this.supabase
      .rpc('get_monthly_budget_progress', { p_couple_space_id: coupleSpaceId, p_month: month });
    
    if (error) {
      throw error;
    }

    if(!data) {
      throw new Error('Failed to retrieve monthly budget progress.');
    }

    const rows = data as FinancialBudgetProgressRow[];
    return rows.map((row) => this.mapBudgetProgressRowToProgress(row));
  }
}
