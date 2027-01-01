import { TestBed } from '@angular/core/testing';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { RecurringTransactionInput } from '../models/recurrence/recurring-transaction.input';
import { FinancialRecurrenceService } from './financial-recurrence.service';

describe('FinancialRecurrenceService', () => {
  const from = vi.fn();

  const rpc = vi.fn();

  const requireAuthenticatedUserId = vi.fn();

  const supabaseClientMock = {
    from,
    rpc,
  } as unknown as SupabaseClient;

  const authServiceMock = {
    requireAuthenticatedUserId,
  } as unknown as AuthService;

  let service: FinancialRecurrenceService;

  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedUserId.mockReturnValue('user-1');

    TestBed.configureTestingModule({
      providers: [
        FinancialRecurrenceService,
        {
          provide: SUPABASE_CLIENT,
          useValue: supabaseClientMock,
        },
        {
          provide: AuthService,
          useValue: authServiceMock,
        },
      ],
    });

    service = TestBed.inject(FinancialRecurrenceService);
  });

  const recurringInput: RecurringTransactionInput = {
    transactionType: 'expense',
    categoryId: 'category-1',
    subcategoryId: 'subcategory-1',
    amount: 200000,
    concept: 'Arriendo',
    expenseScope: 'shared',
    isSmallExpense: false,
    frequencyUnit: 'monthly',
    intervalCount: 2,
    startDate: '2028-01-31',
    endDate: '2028-07-31',
    weekDays: null,
    dayOfMonth: 31,
  };

  it('should send the selected occurrence and new rule to update the series', async () => {
    rpc.mockResolvedValue({ data: 'new-schedule', error: null });
    await expect(service.updateRecurringTransaction('occurrence-1', recurringInput)).resolves.toBe(
      'new-schedule',
    );
    expect(rpc).toHaveBeenCalledWith('change_recurring_transaction_from', {
      p_occurrence_id: 'occurrence-1',
      p_start_date: '2028-01-31',
      p_frequency_unit: 'monthly',
      p_interval_count: 2,
      p_transaction_type: 'expense',
      p_category_id: 'category-1',
      p_amount: 200000,
      p_end_date: '2028-07-31',
      p_week_days: null,
      p_day_of_month: 31,
      p_subcategory_id: 'subcategory-1',
      p_concept: 'Arriendo',
      p_expense_scope: 'shared',
      p_is_small_expense: false,
      p_investment_id: null,
      p_investment_entry_type: null,
      p_clear_investment: false,
    });
  });

  it('should propagate errors when updating a recurrence', async () => {
    const error = new Error('Series update failed');
    rpc.mockResolvedValue({ data: null, error });
    await expect(service.updateRecurringTransaction('occurrence-1', recurringInput)).rejects.toBe(
      error,
    );
  });

  it('should stop from the selected occurrence and return the number removed, including zero', async () => {
    rpc.mockResolvedValue({ data: 0, error: null });
    await expect(service.stopRecurringTransaction('occurrence-1')).resolves.toBe(0);
    expect(rpc).toHaveBeenCalledWith('stop_recurring_transaction_from', {
      p_occurrence_id: 'occurrence-1',
    });
  });

  it('should reject missing identifiers and errors while stopping a recurrence', async () => {
    await expect(service.stopRecurringTransaction(' ')).rejects.toThrow('identifier is required');
    expect(rpc).not.toHaveBeenCalled();
    const error = new Error('Stop failed');
    rpc.mockResolvedValue({ data: null, error });
    await expect(service.stopRecurringTransaction('occurrence-1')).rejects.toBe(error);
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(service.stopRecurringTransaction('occurrence-1')).rejects.toThrow(
      'did not return a count',
    );
  });

  it('should load the schedule and its template amount and investment relationship for an occurrence', async () => {
    const single = vi.fn().mockResolvedValue({
      data: {
        schedule: {
          id: 'schedule-1',
          frequency_unit: 'monthly',
          interval_count: 2,
          week_days: null,
          day_of_month: 31,
          month_of_year: null,
          start_date: '2028-01-31',
          end_date: null,
          is_active: true,
          template: {
            amount: 200000,
            investment_id: 'investment-1',
            investment_entry_type: 'loan_payment',
          },
        },
      },
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ single });
    const select = vi.fn().mockReturnValue({ eq });
    from.mockReturnValue({ select });

    await expect(service.getRecurrenceSchedule('occurrence-1')).resolves.toEqual({
      id: 'schedule-1',
      frequencyUnit: 'monthly',
      intervalCount: 2,
      weekDays: null,
      dayOfMonth: 31,
      monthOfYear: null,
      startDate: '2028-01-31',
      endDate: null,
      isActive: true,
      template: {
        amount: '200000',
        investmentId: 'investment-1',
        investmentEntryType: 'loan_payment',
      },
    });
    expect(from).toHaveBeenCalledWith('recurrence_occurrences');
    expect(select).toHaveBeenCalledWith(expect.stringContaining('investment_id'));
    expect(select).toHaveBeenCalledWith(expect.stringContaining('investment_entry_type'));
    expect(eq).toHaveBeenCalledWith('id', 'occurrence-1');
  });

  it('should create a recurring rule through the RPC and return its schedule ID', async () => {
    rpc.mockResolvedValue({ data: 'schedule-1', error: null });

    await expect(service.createRecurringTransaction(recurringInput)).resolves.toBe('schedule-1');

    expect(requireAuthenticatedUserId).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('create_recurring_transaction', {
      p_frequency_unit: 'monthly',
      p_interval_count: 2,
      p_start_date: '2028-01-31',
      p_end_date: '2028-07-31',
      p_week_days: null,
      p_day_of_month: 31,
      p_transaction_type: 'expense',
      p_category_id: 'category-1',
      p_subcategory_id: 'subcategory-1',
      p_amount: 200000,
      p_concept: 'Arriendo',
      p_expense_scope: 'shared',
      p_is_small_expense: false,
      p_investment_id: null,
      p_investment_entry_type: null,
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('should send absent optional recurrence fields as null', async () => {
    rpc.mockResolvedValue({ data: 'schedule-2', error: null });

    await expect(
      service.createRecurringTransaction({
        ...recurringInput,
        transactionType: 'income',
        subcategoryId: null,
        concept: null,
        expenseScope: null,
        frequencyUnit: 'weekly',
        intervalCount: 1,
        endDate: null,
        weekDays: [1, 5],
        dayOfMonth: null,
      }),
    ).resolves.toBe('schedule-2');

    expect(rpc).toHaveBeenCalledWith(
      'create_recurring_transaction',
      expect.objectContaining({
        p_end_date: null,
        p_week_days: [1, 5],
        p_day_of_month: null,
        p_subcategory_id: null,
        p_concept: null,
        p_expense_scope: null,
      }),
    );
  });

  it('should propagate an error returned by the recurrence RPC', async () => {
    const databaseError = new Error('Recurring rule rejected');
    rpc.mockResolvedValue({ data: null, error: databaseError });

    await expect(service.createRecurringTransaction(recurringInput)).rejects.toBe(databaseError);
  });

  it('should reject a recurrence RPC response without a schedule ID', async () => {
    rpc.mockResolvedValue({ data: null, error: null });

    await expect(service.createRecurringTransaction(recurringInput)).rejects.toThrow(
      'Recurring transaction creation did not return a record.',
    );
  });

  it('should require authentication before calling the recurrence RPC', async () => {
    const authError = new Error('Authentication is required');
    requireAuthenticatedUserId.mockImplementation(() => {
      throw authError;
    });

    await expect(service.createRecurringTransaction(recurringInput)).rejects.toBe(authError);
    expect(rpc).not.toHaveBeenCalled();
  });
});
