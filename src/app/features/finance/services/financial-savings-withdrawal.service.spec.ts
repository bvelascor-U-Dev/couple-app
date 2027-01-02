import { TestBed } from '@angular/core/testing';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import type { SavingsWithdrawalInput } from '../models/savings/savings-withdrawal.input';
import { FinancialSavingsWithdrawalService } from './financial-savings-withdrawal.service';

describe('FinancialSavingsWithdrawalService', () => {
  const from = vi.fn();
  const requireAuthenticatedUserId = vi.fn();
  let service: FinancialSavingsWithdrawalService;
  const withdrawalRow = {
    id: 'withdrawal-1', goal_id: 'goal-1', couple_space_id: 'space-1',
    created_by: 'user-1', amount: 25000, currency_code: 'COP',
    effective_date: '2026-12-20', concept: null,
    financial_transaction_id: null, investment_id: 'investment-1',
    investment_capital_kind: 'additional',
    created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedUserId.mockReturnValue('user-1');
    TestBed.configureTestingModule({
      providers: [
        FinancialSavingsWithdrawalService,
        { provide: SUPABASE_CLIENT, useValue: { from } as unknown as SupabaseClient },
        { provide: AuthService, useValue: { requireAuthenticatedUserId } as unknown as AuthService },
      ],
    });
    service = TestBed.inject(FinancialSavingsWithdrawalService);
  });

  it('loads and maps savings capital for the selected investment', async () => {
    const finalOrder = vi.fn().mockResolvedValue({ data: [withdrawalRow], error: null });
    const firstOrder = vi.fn().mockReturnValue({ order: finalOrder });
    const eq = vi.fn().mockReturnValue({ order: firstOrder });
    const select = vi.fn().mockReturnValue({ eq });
    from.mockReturnValue({ select });

    const result = await service.getSavingsWithdrawalsByInvestment(' investment-1 ');

    expect(from).toHaveBeenCalledWith('savings_withdrawals');
    expect(eq).toHaveBeenCalledWith('investment_id', 'investment-1');
    expect(result).toEqual([expect.objectContaining({
      id: 'withdrawal-1', goalId: 'goal-1', amount: '25000',
      investmentId: 'investment-1', financialTransactionId: null,
      investmentCapitalKind: 'additional',
    })]);
  });

  it('creates a withdrawal for one investment destination and rejects ambiguous destinations', async () => {
    const single = vi.fn().mockResolvedValue({ data: withdrawalRow, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const insert = vi.fn().mockReturnValue({ select });
    from.mockReturnValue({ insert });
    const input = {
      goalId: 'goal-1', amount: 25000, effectiveDate: '2026-12-20', concept: null,
      financialTransactionId: null, investmentId: 'investment-1', investmentCapitalKind: 'additional' as const,
    };

    const result = await service.createSavingsWithdrawal(input);

    expect(insert).toHaveBeenCalledWith({
      goal_id: 'goal-1', amount: 25000, effective_date: '2026-12-20', concept: null,
      financial_transaction_id: null, investment_id: 'investment-1', investment_capital_kind: 'additional',
    });
    expect(result.investmentId).toBe('investment-1');
    await expect(service.createSavingsWithdrawal({
      ...input, financialTransactionId: 'transaction-1',
    } as unknown as SavingsWithdrawalInput))
      .rejects.toThrow('exactly one');
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('limits corrections to the authenticated withdrawal author', async () => {
    const single = vi.fn().mockResolvedValue({ data: withdrawalRow, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const byAuthor = vi.fn().mockReturnValue({ select });
    const byId = vi.fn().mockReturnValue({ eq: byAuthor });
    const update = vi.fn().mockReturnValue({ eq: byId });
    from.mockReturnValue({ update });

    await service.updateSavingsWithdrawal(' withdrawal-1 ', {
      amount: 25000, effectiveDate: '2026-12-20', concept: ' Capital ',
    });

    expect(update).toHaveBeenCalledWith({ amount: 25000, effective_date: '2026-12-20', concept: 'Capital' });
    expect(byId).toHaveBeenCalledWith('id', 'withdrawal-1');
    expect(byAuthor).toHaveBeenCalledWith('created_by', 'user-1');
  });
});
