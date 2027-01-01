import { inject, Service } from '@angular/core';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import {
  RecurrenceFrequencyUnit,
  RecurringTransactionInput,
  RecurringTransactionUpdateInput,
} from '../models/recurrence/recurring-transaction.input';
import { RecurrenceSchedule } from '../models/recurrence/recurrence-schedule.model';
import type { InvestmentEntryType } from '../models/investments/investment-transaction-link.model';

interface RecurringTransactionTemplateRow {
  amount: number | string;
  investment_id: string | null;
  investment_entry_type: InvestmentEntryType | null;
}

interface RecurrenceScheduleRow {
  id: string;
  frequency_unit: RecurrenceFrequencyUnit;
  interval_count: number;
  week_days: number[] | null;
  day_of_month: number | null;
  month_of_year: number | null;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
}

@Service()
export class FinancialRecurrenceService {
  private readonly supabase = inject(SUPABASE_CLIENT);

  private readonly authService = inject(AuthService);

  public async createRecurringTransaction(input: RecurringTransactionInput): Promise<string> {
    this.authService.requireAuthenticatedUserId();

    const { data, error } = await this.supabase.rpc('create_recurring_transaction', {
      p_frequency_unit: input.frequencyUnit,
      p_interval_count: input.intervalCount,
      p_start_date: input.startDate,
      p_end_date: input.endDate ?? null,
      p_week_days: input.weekDays ?? null,
      p_day_of_month: input.dayOfMonth ?? null,
      p_transaction_type: input.transactionType,
      p_category_id: input.categoryId,
      p_subcategory_id: input.subcategoryId ?? null,
      p_amount: input.amount,
      p_concept: input.concept ?? null,
      p_expense_scope: input.expenseScope ?? null,
      p_is_small_expense: input.isSmallExpense ?? false,
      p_investment_id: input.investmentId ?? null,
      p_investment_entry_type: input.investmentEntryType ?? null,
    });

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Recurring transaction creation did not return a record.');
    }

    return data;
  }

  public async updateRecurringTransaction(
    recurrenceOccurrenceId: string,
    input: RecurringTransactionUpdateInput,
  ): Promise<string> {
    this.authService.requireAuthenticatedUserId();

    const { data, error } = await this.supabase.rpc('change_recurring_transaction_from', {
      p_occurrence_id: recurrenceOccurrenceId,
      p_start_date: input.startDate,
      p_frequency_unit: input.frequencyUnit,
      p_interval_count: input.intervalCount,
      p_transaction_type: input.transactionType,
      p_category_id: input.categoryId,
      p_amount: input.amount,
      p_end_date: input.endDate ?? null,
      p_week_days: input.weekDays ?? null,
      p_day_of_month: input.dayOfMonth ?? null,
      p_subcategory_id: input.subcategoryId ?? null,
      p_concept: input.concept ?? null,
      p_expense_scope: input.expenseScope ?? null,
      p_is_small_expense: input.isSmallExpense ?? false,
      p_investment_id: input.investmentId ?? null,
      p_investment_entry_type: input.investmentEntryType ?? null,
      p_clear_investment: input.clearInvestment ?? false,
    });

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error('Recurring transaction update did not return a record.');
    }

    return data;
  }

  public async stopRecurringTransaction(recurrenceOccurrenceId: string): Promise<number> {
    this.authService.requireAuthenticatedUserId();

    if (!recurrenceOccurrenceId.trim()) {
      throw new Error('A recurrence occurrence identifier is required.');
    }

    const { data, error } = await this.supabase.rpc('stop_recurring_transaction_from', {
      p_occurrence_id: recurrenceOccurrenceId,
    });

    if (error) {
      throw error;
    }
    if (data === null) {
      throw new Error('Stopping the recurrence did not return a count.');
    }
    return data;
  }

  private mapRecurrenceSchedule(
    row: RecurrenceScheduleRow & { template: RecurringTransactionTemplateRow },
  ): RecurrenceSchedule {
    return {
      id: row.id,
      frequencyUnit: row.frequency_unit,
      intervalCount: row.interval_count,
      weekDays: row.week_days,
      dayOfMonth: row.day_of_month,
      monthOfYear: row.month_of_year,
      startDate: row.start_date,
      endDate: row.end_date,
      isActive: row.is_active,
      template: {
        amount: String(row.template.amount),
        investmentId: row.template.investment_id,
        investmentEntryType: row.template.investment_entry_type,
      },
    };
  }

  public async getRecurrenceSchedule(occurrenceId: string): Promise<RecurrenceSchedule> {
    this.authService.requireAuthenticatedUserId();

    if (!occurrenceId.trim()) {
      throw new Error('A recurrence occurrence identifier is required.');
    }

    const { data, error } = await this.supabase
      .from('recurrence_occurrences')
      .select(
        `
        schedule:recurrence_schedules (
          id,
          frequency_unit,
          interval_count,
          week_days,
          day_of_month,
          month_of_year,
          start_date,
          end_date,
          is_active,
          template:recurring_transaction_templates (
            amount,
            investment_id,
            investment_entry_type
          )
        )
      `,
      )
      .eq('id', occurrenceId)
      .single();

    if (error) {
      throw error;
    }

    const result = data as unknown as {
      schedule:
        | (RecurrenceScheduleRow & {
            template: RecurringTransactionTemplateRow | null;
          })
        | null;
    };

    if (!result.schedule) {
      throw new Error('The recurrence schedule could not be found.');
    }

    if (!result.schedule.template) {
      throw new Error('The recurring transaction template could not be found.');
    }

    return this.mapRecurrenceSchedule({
      ...result.schedule,
      template: result.schedule.template,
    });
  }
}
