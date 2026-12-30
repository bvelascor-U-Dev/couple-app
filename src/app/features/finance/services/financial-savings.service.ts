import { inject, Service } from '@angular/core';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { SavingsGoal, SavingsGoalScope, SavingsGoalStatus, SavingsGoalVisibility } from '../models/savings/savings-goals.model';
import { SavingsGoalProgress } from '../models/savings/savings-goals-progress.model';
import { SavingsGoalsInput, SavingsGoalsUpdateInput } from '../models/savings/savings-goals-input.model';
import { SavingsContribution } from '../models/savings/savings-contributions.model';
import type {
  SavingsContributionInput,
  SavingsContributionUpdateInput,
} from '../models/savings/savings-contribution-input.model';

interface SavingsGoalRow {
  id: string;
  couple_space_id: string;
  created_by: string;
  name: string;
  scope: SavingsGoalScope;
  visibility: SavingsGoalVisibility;
  target_amount: number | string;
  currency_code: string;
  target_date: string | null;
  status: SavingsGoalStatus;
  created_at: string;
  updated_at: string;
}

interface SavingsGoalProgressRow {
  goal_id: string;
  currency_code: string;
  target_amount: number | string;
  total_saved: number | string;
  current_member_contributed: number | string;
  partner_contributed: number | string;
  remaining_amount: number | string;
  percentage_achieved: number | string;
  saved_to_date: number | string;
  current_member_to_date: number | string;
  partner_to_date: number | string;
  remaining_to_date: number | string;
  percentage_to_date: number | string;
}

interface SavingsContributionRow {
  id: string;
  goal_id: string;
  couple_space_id: string;
  created_by: string;
  amount: number | string;
  currency_code: string;
  effective_date: string;
  concept: string | null;
  recurrence_occurrence_id: string | null;
  created_at: string;
  updated_at: string;
}

@Service()
export class FinancialSavingsService {
  private readonly supabase = inject(SUPABASE_CLIENT);
  private readonly authService = inject(AuthService);

  private mapSavingsGoalRowToModel(row: SavingsGoalRow): SavingsGoal {
    return {
        id: row.id,
        coupleSpaceId: row.couple_space_id,
        createdBy: row.created_by,
        name: row.name,
        scope: row.scope,
        visibility: row.visibility,
        targetAmount: String(row.target_amount),
        currencyCode: row.currency_code,
        targetDate: row.target_date,
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
  }

  private mapSavingsGoalProgressRowToModel(row: SavingsGoalProgressRow): SavingsGoalProgress {
    if ([row.saved_to_date, row.current_member_to_date, row.partner_to_date, row.remaining_to_date, row.percentage_to_date].some((value) => value == null || !Number.isFinite(Number(value)))) {
      throw new Error('SAVINGS_PROGRESS_MIGRATION_REQUIRED');
    }
    return {
        goalId: row.goal_id,
        currencyCode: row.currency_code,
        targetAmount: String(row.target_amount),
        totalSaved: String(row.total_saved),
        currentMemberContributed: String(row.current_member_contributed),
        partnerContributed: String(row.partner_contributed),
        remainingAmount: String(row.remaining_amount),
        percentageAchieved: String(row.percentage_achieved),
        savedToDate: String(row.saved_to_date),
        currentMemberToDate: String(row.current_member_to_date),
        partnerToDate: String(row.partner_to_date),
        remainingToDate: String(row.remaining_to_date),
        percentageToDate: String(row.percentage_to_date),
    };
  }

  private mapSavingsContributionRowToModel(row: SavingsContributionRow): SavingsContribution {
    return {
      id: row.id,
      goalId: row.goal_id,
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
  }

  public async getSavingsGoals(coupleSpaceId: string): Promise<SavingsGoal[]> {
    this.authService.requireAuthenticatedUserId();

    if(!coupleSpaceId) {
      throw new Error('Couple space ID is required to fetch savings goals.');
    }

    const {data, error} = await this.supabase
      .from('savings_goals')
      .select('*')
      .eq('couple_space_id', coupleSpaceId);

    if (error) {
      throw error;
    }

    const rows = (data ?? []) as SavingsGoalRow[];
    return rows.map(row => this.mapSavingsGoalRowToModel(row));
  }

  public async createSavingsGoal(
    goalInput: SavingsGoalsInput,
  ): Promise<SavingsGoal> {
    this.authService.requireAuthenticatedUserId();

    const name = goalInput.name.trim();
    const openingAmount = goalInput.openingAmount ?? 0;

    if (!name) {
      throw new Error('A savings goal name is required.');
    }

    if (
      !Number.isFinite(goalInput.targetAmount) ||
      goalInput.targetAmount <= 0
    ) {
      throw new Error('Target amount must be a positive finite number.');
    }

    if (!Number.isFinite(openingAmount) || openingAmount < 0) {
      throw new Error('Opening amount must be a non-negative finite number.');
    }

    if (goalInput.status !== 'active') {
      throw new Error('A new savings goal must start as active.');
    }

    const { data, error } = await this.supabase
      .rpc('create_savings_goal', {
        p_name: name,
        p_scope: goalInput.scope,
        p_target_amount: goalInput.targetAmount,
        p_visibility: goalInput.visibility,
        p_target_date: goalInput.targetDate,
        p_opening_amount: openingAmount,
        p_opening_date: goalInput.openingDate || undefined,
      })
      .single();

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Failed to create the savings goal.');
    }

    return this.mapSavingsGoalRowToModel(data as SavingsGoalRow);
  }

  public async updateSavingsGoal(goalId: string, goalInput: SavingsGoalsUpdateInput): Promise<SavingsGoal> {
    this.authService.requireAuthenticatedUserId();
    
    if(!goalId) {
      throw new Error('Goal ID is required to update a savings goal.');
    }
    if(goalInput.targetAmount <= 0 || goalInput.targetAmount === null || goalInput.targetAmount === undefined) {
      throw new Error('Target amount must be a positive number.');
    }

    if (!goalInput.name.trim()) {
        throw new Error('A savings goal name is required.');
    }

    if (!Number.isFinite(goalInput.targetAmount) || goalInput.targetAmount <= 0) {
        throw new Error('Target amount must be a positive finite number.');
    }

    const { data, error } = await this.supabase
      .from('savings_goals')
      .update({
        name: goalInput.name,
        visibility: goalInput.visibility,
        target_amount: goalInput.targetAmount,
        target_date: goalInput.targetDate,
        status: goalInput.status
      })
      .eq('id', goalId)
      .select('*')
      .single();

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Failed to update the savings goal.');
    }

    return this.mapSavingsGoalRowToModel(data as SavingsGoalRow);
  }

  public async deleteSavingsGoal(goalId: string): Promise<void> {
    this.authService.requireAuthenticatedUserId();

    if(!goalId) {
      throw new Error('Goal ID is required to delete a savings goal.');
    }

    const { data, error } = await this.supabase
      .from('savings_goals')
      .delete()
      .eq('id', goalId)
      .select('id')
      .single();

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Failed to delete the savings goal.');
    }
  }

  public async getSavingsGoalProgress(coupleSpaceId: string): Promise<SavingsGoalProgress[]> {
    this.authService.requireAuthenticatedUserId();

    if(!coupleSpaceId) {
      throw new Error('Couple space ID is required to fetch savings goal progress.');
    }

    const {data, error} = await this.supabase.rpc('get_savings_goals_progress', { p_couple_space_id: coupleSpaceId });

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('No savings goal progress found for the provided couple space ID.');
    }

    const rows = (data ?? []) as SavingsGoalProgressRow[];
    return rows.map(row => this.mapSavingsGoalProgressRowToModel(row));
  }

  public async getSavingsContributions(goalId: string): Promise<SavingsContribution[]> {
    this.authService.requireAuthenticatedUserId();

    if (!goalId?.trim()) {
      throw new Error('A savings goal ID is required to fetch contributions.');
    }

    const { data, error } = await this.supabase
      .from('savings_contributions')
      .select('*')
      .eq('goal_id', goalId)
      .order('effective_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      throw error;
    }

    const rows = (data ?? []) as SavingsContributionRow[];
    return rows.map((row) => this.mapSavingsContributionRowToModel(row));
  }

  public async createSavingsContribution(
    input: SavingsContributionInput,
  ): Promise<SavingsContribution> {
    this.authService.requireAuthenticatedUserId();

    if (!input.goalId?.trim()) {
      throw new Error('A savings goal ID is required to create a contribution.');
    }

    this.validateSavingsContributionInput(input);

    const { data, error } = await this.supabase
      .from('savings_contributions')
      .insert({
        goal_id: input.goalId,
        amount: input.amount,
        effective_date: input.effectiveDate,
        concept: input.concept?.trim() || null,
      })
      .select('*')
      .single();

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Failed to create the savings contribution.');
    }

    return this.mapSavingsContributionRowToModel(data as SavingsContributionRow);
  }

  public async updateSavingsContribution(
    contributionId: string,
    input: SavingsContributionUpdateInput,
  ): Promise<SavingsContribution> {
    const userId = this.authService.requireAuthenticatedUserId();

    if (!contributionId?.trim()) {
      throw new Error('A savings contribution ID is required to update a contribution.');
    }

    this.validateSavingsContributionInput(input);

    const { data, error } = await this.supabase
      .from('savings_contributions')
      .update({
        amount: input.amount,
        effective_date: input.effectiveDate,
        concept: input.concept?.trim() || null,
      })
      .eq('id', contributionId)
      .eq('created_by', userId)
      .select('*')
      .single();

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Failed to update the savings contribution.');
    }

    return this.mapSavingsContributionRowToModel(data as SavingsContributionRow);
  }

  public async deleteSavingsContribution(contributionId: string): Promise<void> {
    const userId = this.authService.requireAuthenticatedUserId();

    if (!contributionId?.trim()) {
      throw new Error('A savings contribution ID is required to delete a contribution.');
    }

    const { data, error } = await this.supabase
      .from('savings_contributions')
      .delete()
      .eq('id', contributionId)
      .eq('created_by', userId)
      .select('id')
      .single();

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Failed to delete the savings contribution.');
    }
  }

  private validateSavingsContributionInput(input: SavingsContributionUpdateInput): void {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Contribution amount must be a positive finite number.');
    }

    if (!input.effectiveDate?.trim()) {
      throw new Error('An effective date is required for the savings contribution.');
    }

    if (input.concept && input.concept.trim().length > 180) {
      throw new Error('Contribution concept cannot exceed 180 characters.');
    }
  }
}
