import { TestBed } from '@angular/core/testing';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { FinancialInvestmentsService } from './financial-investments.service';

describe('FinancialInvestmentsService', () => {
  const rpc = vi.fn();
  const from = vi.fn();
  const requireAuthenticatedUserId = vi.fn();
  let service: FinancialInvestmentsService;
  const investmentRow = {
    id: 'investment-1', couple_space_id: 'space-1', created_by: 'user-1',
    name: 'Negocio', description: null, scope: 'personal', currency_code: 'COP',
    start_date: '2026-12-20', financed_amount: '100000', financing_status: 'open',
    financing_closed_at: null, status: 'active', closed_at: null,
    created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedUserId.mockReturnValue('user-1');
    TestBed.configureTestingModule({
      providers: [
        FinancialInvestmentsService,
        { provide: SUPABASE_CLIENT, useValue: { rpc, from } as unknown as SupabaseClient },
        { provide: AuthService, useValue: { requireAuthenticatedUserId } as unknown as AuthService },
      ],
    });
    service = TestBed.inject(FinancialInvestmentsService);
  });

  it('sends mixed initial capital to the atomic creation operation and maps the investment', async () => {
    const single = vi.fn().mockResolvedValue({ data: investmentRow, error: null });
    rpc.mockReturnValue({ select: vi.fn().mockReturnValue({ single }) });

    const result = await service.createInvestment({
      name: ' Negocio ', description: null, scope: 'personal', startDate: '2026-12-20',
      ownAmount: 50000, financedAmount: 100000, savingsGoalId: 'goal-1', savingsAmount: 25000,
    });

    expect(rpc).toHaveBeenCalledWith('create_financial_investment', {
      p_name: 'Negocio', p_description: null, p_scope: 'personal',
      p_start_date: '2026-12-20', p_own_amount: 50000, p_financed_amount: 100000,
      p_savings_goal_id: 'goal-1', p_savings_amount: 25000,
    });
    expect(result).toEqual(expect.objectContaining({
      id: 'investment-1', createdBy: 'user-1', financedAmount: '100000',
    }));
  });

  it('maps recovery progress and excludes an invalid cutoff date before querying', async () => {
    rpc.mockResolvedValue({ data: [{
      investment_id: 'investment-1', currency_code: 'COP',
      initial_own_capital: 50000, initial_financed_amount: 100000,
      initial_investment_amount: 150000, additional_capital: 0,
      loan_payments_total: 25000, investment_costs_total: 0,
      returns_total: 40000, recovery_base: 150000, recovered_percentage: 26.67,
      remaining_to_recover: 110000, net_result: -110000, surplus: 0,
      elapsed_months: 2, average_monthly_return_percentage: 13.33,
      financing_payment_percentage: 25, future_returns_recorded: 0,
      future_payments_recorded: 5000,
    }], error: null });

    const result = await service.getInvestmentsProgress(' space-1 ', '2026-12-31');

    expect(rpc).toHaveBeenCalledWith('get_financial_investments_progress', {
      p_couple_space_id: 'space-1', p_as_of_date: '2026-12-31',
    });
    expect(result[0]).toEqual(expect.objectContaining({
      investmentId: 'investment-1', recoveryBase: '150000',
      recoveredPercentage: '26.67', futurePaymentsRecorded: '5000',
    }));
    await expect(service.getInvestmentsProgress('space-1', '2026-02-30')).rejects.toThrow();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('calls separate operations to mark financing paid and close an investment', async () => {
    const single = vi.fn()
      .mockResolvedValueOnce({ data: { ...investmentRow, financing_status: 'paid' }, error: null })
      .mockResolvedValueOnce({ data: { ...investmentRow, status: 'closed' }, error: null });
    rpc.mockReturnValue({ select: vi.fn().mockReturnValue({ single }) });

    const paid = await service.markInvestmentFinancingPaid(' investment-1 ');
    const closed = await service.closeInvestment('investment-1');

    expect(rpc).toHaveBeenNthCalledWith(1, 'mark_investment_financing_paid', { p_investment_id: 'investment-1' });
    expect(rpc).toHaveBeenNthCalledWith(2, 'close_financial_investment', { p_investment_id: 'investment-1' });
    expect(paid.financingStatus).toBe('paid');
    expect(closed.status).toBe('closed');
  });

  it('creates additional own capital and restricts its deletion to the authenticated author', async () => {
    const capitalRow = {
      id: 'capital-1', investment_id: 'investment-1', couple_space_id: 'space-1',
      created_by: 'user-1', capital_kind: 'additional', amount: 50000,
      currency_code: 'COP', effective_date: '2026-12-20', concept: null,
      created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z',
    };
    const createSingle = vi.fn().mockResolvedValue({ data: capitalRow, error: null });
    const createSelect = vi.fn().mockReturnValue({ single: createSingle });
    const insert = vi.fn().mockReturnValue({ select: createSelect });
    const deleteSingle = vi.fn().mockResolvedValue({ data: { id: 'capital-1' }, error: null });
    const deleteSelect = vi.fn().mockReturnValue({ single: deleteSingle });
    const byAuthor = vi.fn().mockReturnValue({ select: deleteSelect });
    const byId = vi.fn().mockReturnValue({ eq: byAuthor });
    const remove = vi.fn().mockReturnValue({ eq: byId });
    from.mockReturnValueOnce({ insert }).mockReturnValueOnce({ delete: remove });

    const created = await service.createInvestmentCapitalContribution({
      investmentId: 'investment-1', capitalKind: 'additional', amount: 50000,
      effectiveDate: '2026-12-20', concept: null,
    });
    await service.deleteInvestmentCapitalContribution(created.id);

    expect(insert).toHaveBeenCalledWith({
      investment_id: 'investment-1', capital_kind: 'additional', amount: 50000,
      effective_date: '2026-12-20', concept: null,
    });
    expect(created.amount).toBe('50000');
    expect(byId).toHaveBeenCalledWith('id', 'capital-1');
    expect(byAuthor).toHaveBeenCalledWith('created_by', 'user-1');
  });
});
