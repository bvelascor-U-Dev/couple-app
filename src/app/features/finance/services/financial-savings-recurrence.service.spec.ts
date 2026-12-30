import { TestBed } from '@angular/core/testing';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { FinancialSavingsRecurrenceService } from './financial-savings-recurrence.service';

describe('FinancialSavingsRecurrenceService', () => {
  const rpc = vi.fn();
  const from = vi.fn();
  let service: FinancialSavingsRecurrenceService;
  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({ providers: [FinancialSavingsRecurrenceService, { provide: SUPABASE_CLIENT, useValue: { rpc, from } }, { provide: AuthService, useValue: { requireAuthenticatedUserId: () => 'u' } }] });
    service = TestBed.inject(FinancialSavingsRecurrenceService);
  });

  it('sends recurrence details and preserves a zero count when stopping', async () => {
    rpc.mockResolvedValueOnce({ data: 'schedule', error: null }).mockResolvedValueOnce({ data: 0, error: null });
    await expect(service.createRecurringTransaction({ goalId: 'g', amount: 100, startDate: '2026-12-01', frequencyUnit: 'monthly', intervalCount: 1, endDate: null, weekDays: null })).resolves.toBe('schedule');
    expect(rpc).toHaveBeenCalledWith('create_recurring_savings_contribution', expect.objectContaining({ p_goal_id: 'g', p_amount: 100, p_frequency_unit: 'monthly' }));
    await expect(service.stopRecurringSavingsContribution('o')).resolves.toBe(0);
  });

  it('maps the selected scheduled date and reports inaccessible schedules', async () => {
    const single = vi.fn().mockResolvedValue({ data: { scheduled_date: '2027-01-31', schedule: { id: 's', frequency_unit: 'monthly', interval_count: 1, week_days: null, day_of_month: 31, month_of_year: null, start_date: '2026-12-31', end_date: null, is_active: true, template: { goal_id: 'g', amount: 200, currency_code: 'COP', concept: null } } }, error: null });
    from.mockReturnValue({ select: () => ({ eq: () => ({ single }) }) });
    await expect(service.getSavingsRecurrenceSchedule('o')).resolves.toMatchObject({ selectedDate: '2027-01-31', template: { goalId: 'g', amount: '200' } });
    single.mockResolvedValue({ data: { scheduled_date: '2027-01-31', schedule: null }, error: null });
    await expect(service.getSavingsRecurrenceSchedule('o')).rejects.toThrow();
  });
});
