import { TestBed } from '@angular/core/testing';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { FinancialSavingsService } from './financial-savings.service';

describe('FinancialSavingsService', () => {
  const from = vi.fn();
  const rpc = vi.fn();
  const auth = vi.fn();
  let response: { data: any; error: any };
  const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), single: vi.fn(), then: (resolve: (value: unknown) => unknown, reject: (value: unknown) => unknown) => Promise.resolve(response).then(resolve, reject) };
  const contribution = { id: 'c', goal_id: 'g', couple_space_id: 's', created_by: 'u', amount: 100, currency_code: 'COP', effective_date: '2026-12-01', concept: null, recurrence_occurrence_id: null, created_at: 't', updated_at: 't' };
  let service: FinancialSavingsService;
  beforeEach(() => {
    vi.clearAllMocks();
    response = { data: contribution, error: null };
    for (const method of [query.select, query.eq, query.order, query.insert, query.update, query.delete]) method.mockReturnValue(query);
    query.single.mockImplementation(() => Promise.resolve(response));
    from.mockReturnValue(query);
    auth.mockReturnValue('u');
    TestBed.configureTestingModule({ providers: [FinancialSavingsService, { provide: SUPABASE_CLIENT, useValue: { from, rpc } }, { provide: AuthService, useValue: { requireAuthenticatedUserId: auth } }] });
    service = TestBed.inject(FinancialSavingsService);
  });

  it('creates manual contributions without sending ownership and validates amounts', async () => {
    await expect(service.createSavingsContribution({ goalId: 'g', amount: 0, effectiveDate: '2026-12-01' })).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
    await expect(service.createSavingsContribution({ goalId: 'g', amount: 100, effectiveDate: '2026-12-01', concept: '  ' })).resolves.toMatchObject({ goalId: 'g', amount: '100' });
    expect(query.insert).toHaveBeenCalledWith({ goal_id: 'g', amount: 100, effective_date: '2026-12-01', concept: null });
  });

  it('limits contribution updates and deletes to the authenticated creator', async () => {
    await service.updateSavingsContribution('c', { amount: 100, effectiveDate: '2026-12-01' });
    await service.deleteSavingsContribution('c');
    expect(query.eq).toHaveBeenCalledWith('created_by', 'u');
    expect(query.update).toHaveBeenCalledWith({ amount: 100, effective_date: '2026-12-01', concept: null });
    response = { data: null, error: new Error('denied') };
    await expect(service.deleteSavingsContribution('other')).rejects.toThrow('denied');
  });

  it('maps progress separately for today and future and rejects an outdated response', async () => {
    rpc.mockResolvedValue({ data: [{ goal_id: 'g', currency_code: 'COP', target_amount: 1000, total_saved: 700, current_member_contributed: 400, partner_contributed: 300, remaining_amount: 300, percentage_achieved: 70, saved_to_date: 200, current_member_to_date: 100, partner_to_date: 100, remaining_to_date: 800, percentage_to_date: 20 }], error: null });
    await expect(service.getSavingsGoalProgress('s')).resolves.toMatchObject([{ savedToDate: '200', totalSaved: '700', percentageToDate: '20' }]);
    expect(rpc).toHaveBeenCalledWith('get_savings_goals_progress', { p_couple_space_id: 's' });
    rpc.mockResolvedValue({ data: [{ goal_id: 'g' }], error: null });
    await expect(service.getSavingsGoalProgress('s')).rejects.toThrow('SAVINGS_PROGRESS_MIGRATION_REQUIRED');
  });

  it('creates goals and opening balances through one RPC with optional defaults', async () => {
    response = { data: {
      id: 'g', couple_space_id: 's', created_by: 'u', name: 'Viaje',
      scope: 'personal', visibility: 'private', target_amount: 10000000,
      currency_code: 'COP', target_date: null, status: 'active',
      created_at: 't', updated_at: 't',
    }, error: null };
    rpc.mockReturnValue(query);

    await expect(service.createSavingsGoal({
      name: ' Viaje ', scope: 'personal', visibility: 'private',
      targetAmount: 10000000, targetDate: null, status: 'active',
      openingAmount: 5000000, openingDate: '2026-12-01',
    })).resolves.toMatchObject({ id: 'g', targetAmount: '10000000', createdBy: 'u' });

    expect(rpc).toHaveBeenCalledWith('create_savings_goal', {
      p_name: 'Viaje', p_scope: 'personal', p_visibility: 'private',
      p_target_amount: 10000000, p_target_date: null,
      p_opening_amount: 5000000, p_opening_date: '2026-12-01',
    });
    expect(from).not.toHaveBeenCalled();

    await service.createSavingsGoal({
      name: 'Viaje', scope: 'personal', visibility: 'private',
      targetAmount: 10000000, targetDate: null, status: 'active',
    });
    expect(rpc).toHaveBeenLastCalledWith('create_savings_goal', expect.objectContaining({
      p_opening_amount: 0, p_opening_date: undefined,
    }));

    response = { data: null, error: new Error('opening balance failed') };
    await expect(service.createSavingsGoal({
      name: 'Viaje', scope: 'personal', visibility: 'private',
      targetAmount: 1000, targetDate: null, status: 'active', openingAmount: 100,
    })).rejects.toThrow('opening balance failed');
  });

  it('rejects invalid opening amounts before calling the creation RPC', async () => {
    for (const openingAmount of [-1, NaN, Infinity]) {
      await expect(service.createSavingsGoal({
        name: 'Viaje', scope: 'personal', visibility: 'private',
        targetAmount: 1000, targetDate: null, status: 'active', openingAmount,
      })).rejects.toThrow('Opening amount must be a non-negative finite number.');
    }
    expect(rpc).not.toHaveBeenCalled();
  });
});
