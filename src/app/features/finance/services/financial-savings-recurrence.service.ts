import { inject, Service } from '@angular/core';
import type { RecurrenceFrequencyUnit } from '../models/recurrence/recurring-transaction.input';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { RecurringSavingsContributionInput, RecurringSavingsContributionUpdateInput } from '../models/savings/savings-recurring-contribution-input.model';
import type { SavingsRecurrenceSchedule } from '../models/savings/savings-recurrence-schedule.model';

interface RecurringSavingsTemplateRow {
  goal_id: string;
  amount: number | string;
  currency_code: string;
  concept: string | null;
}

interface SavingsRecurrenceScheduleRow {
  id: string;
  frequency_unit: RecurrenceFrequencyUnit;
  interval_count: number;
  week_days: number[] | null;
  day_of_month: number | null;
  month_of_year: number | null;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
  template: RecurringSavingsTemplateRow | null;
}

@Service()
export class FinancialSavingsRecurrenceService {
    private readonly supabase = inject(SUPABASE_CLIENT);
    private readonly authService = inject(AuthService);

    public async createRecurringTransaction (input: RecurringSavingsContributionInput): Promise<string>{
        this.authService.requireAuthenticatedUserId();

        const {data, error} = await this.supabase.rpc('create_recurring_savings_contribution',{
            p_goal_id: input.goalId,
            p_frequency_unit: input.frequencyUnit,
            p_interval_count: input.intervalCount,
            p_start_date: input.startDate,
            p_amount: input.amount,
            p_end_date: input.endDate ?? null,
            p_week_days: input.weekDays ?? null,
            p_concept: input.concept ?? null,
        });

        if(error){
            throw error;
        }

        if(!data){
            throw new Error('Recurrring saving creation did not return a record.');
        }

        return data;

    }

    public async updateRecurringTransaction (occurrenceId: string, input: RecurringSavingsContributionUpdateInput): Promise<string>{
        this.authService.requireAuthenticatedUserId();

        const{data,error} = await this.supabase.rpc('change_recurring_savings_from',{
            p_occurrence_id: occurrenceId,
            p_start_date: input.startDate,
            p_frequency_unit: input.frequencyUnit,
            p_interval_count: input.intervalCount,
            p_amount: input.amount,
            p_end_date: input.endDate ?? null,
            p_week_days: input.weekDays ?? null,
            p_concept: input.concept ?? null,
        });

        if(error){
            throw error;
        }

        if(!data){
            throw new Error ('Recurring saving update did not return a record.')
        }
        
        return data;
    }

    public async stopRecurringSavingsContribution(occurrenceId: string): Promise<number> {
        this.authService.requireAuthenticatedUserId();

        if (!occurrenceId.trim()) {
            throw new Error('A recurrence occurrence identifier is required.');
        }

        const { data, error } = await this.supabase.rpc('stop_recurring_savings_from', {
            p_occurrence_id: occurrenceId,
        });

        if (error) {
            throw error;
        }

        if (data === null || data === undefined) {
            throw new Error('Stopping the savings recurrence did not return a count.');
        }

        return data;
    }

    public async getSavingsRecurrenceSchedule(occurrenceId: string): Promise<SavingsRecurrenceSchedule> {
        this.authService.requireAuthenticatedUserId();

        if (!occurrenceId.trim()) {
            throw new Error('A recurrence occurrence identifier is required.');
        }

        const { data, error } = await this.supabase
            .from('recurrence_occurrences')
            .select(`
                scheduled_date,
                schedule:recurrence_schedules (
                    id, frequency_unit, interval_count, week_days, day_of_month,
                    month_of_year, start_date, end_date, is_active,
                    template:recurring_savings_templates (goal_id, amount, currency_code, concept)
                )
            `)
            .eq('id', occurrenceId)
            .single();

        if (error) {
            throw error;
        }

        const result = data as unknown as { scheduled_date: string; schedule: SavingsRecurrenceScheduleRow | null } | null;
        if (!result?.schedule?.template || !result.scheduled_date) {
            throw new Error('The savings recurrence schedule or template could not be found.');
        }

        const row = result.schedule;
        const template = row.template!;
        return {
            selectedDate: result.scheduled_date,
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
                goalId: template.goal_id,
                amount: String(template.amount),
                currencyCode: template.currency_code,
                concept: template.concept,
            },
        };
    }
}
