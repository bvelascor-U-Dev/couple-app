import { TestBed } from '@angular/core/testing';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { FinancialBudgetService } from './financial-budget.service';

describe('FinancialBudgetService', () => {
  const from = vi.fn();
  const rpc = vi.fn();
  const authenticate = vi.fn();
  const row = {
    id: 'budget-1',
    couple_space_id: 'space-1',
    created_by: 'user-1',
    owner_id: 'user-1',
    scope: 'personal',
    amount: '150000',
    currency_code: 'COP',
    category_id: null,
    expense_scope_filter: null,
    only_small_expenses: false,
    is_active: true,
    created_at: '2026-12-01',
    updated_at: '2026-12-01',
  };
  const input = {
    scope: 'personal' as const,
    amount: 150000,
    categoryId: null,
    expenseScopeFilter: null,
    onlySmallExpenses: false,
    isActive: true,
  };
  let service: FinancialBudgetService;
  let response: { data: unknown; error: Error | null };
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    single: vi.fn(),
    then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
      Promise.resolve(response).then(resolve, reject),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    response = { data: row, error: null };
    for (const method of [
      query.select,
      query.eq,
      query.order,
      query.insert,
      query.update,
      query.delete,
    ]) {
      method.mockReturnValue(query);
    }
    query.single.mockImplementation(() => Promise.resolve(response));
    from.mockReturnValue(query);
    authenticate.mockReturnValue('user-1');
    TestBed.configureTestingModule({
      providers: [
        FinancialBudgetService,
        { provide: SUPABASE_CLIENT, useValue: { from, rpc } },
        { provide: AuthService, useValue: { requireAuthenticatedUserId: authenticate } },
      ],
    });
    service = TestBed.inject(FinancialBudgetService);
  });

  it('should create and update a budget with allowed fields and reject an invalid amount', async () => {
    await expect(service.createBudget({ ...input, amount: 0 })).rejects.toThrow('positive finite');
    expect(from).not.toHaveBeenCalled();
    await expect(service.createBudget(input)).resolves.toMatchObject({
      id: 'budget-1',
      amount: '150000',
      ownerId: 'user-1',
    });
    expect(query.insert).toHaveBeenCalledWith({
      scope: 'personal',
      amount: 150000,
      category_id: null,
      expense_scope_filter: null,
      only_small_expenses: false,
      is_active: true,
    });
    const { scope, ...update } = input;
    await service.updateBudget('budget-1', update);
    expect(query.update).toHaveBeenCalledWith({
      amount: 150000,
      category_id: null,
      expense_scope_filter: null,
      only_small_expenses: false,
      is_active: true,
    });
    expect(query.eq).toHaveBeenCalledWith('id', 'budget-1');
    expect(authenticate).toHaveBeenCalled();
  });

  it('should delete by ID and propagate a denied deletion', async () => {
    response = { data: { id: 'budget-1' }, error: null };
    await expect(service.deleteBudget('budget-1')).resolves.toBeUndefined();
    expect(query.delete).toHaveBeenCalledTimes(1);
    expect(query.eq).toHaveBeenCalledWith('id', 'budget-1');
    const error = new Error('Deletion denied');
    response = { data: null, error };
    await expect(service.deleteBudget('budget-1')).rejects.toBe(error);
  });

  it('should load scoped budgets and map monthly progress from the RPC', async () => {
    response = { data: [row], error: null };
    await expect(service.getBudgets('space-1')).resolves.toMatchObject([
      { id: 'budget-1', coupleSpaceId: 'space-1' },
    ]);
    expect(query.eq).toHaveBeenCalledWith('couple_space_id', 'space-1');
    rpc.mockResolvedValue({
      error: null,
      data: [
        {
          budget_id: 'budget-1',
          couple_space_id: 'space-1',
          created_by: 'user-1',
          owner_id: 'user-1',
          scope: 'personal',
          month: '2026-12-01',
          category_id: null,
          category_name: null,
          expense_scope_filter: null,
          only_small_expenses: false,
          currency_code: 'COP',
          amount: '150000',
          consumed_amount: '150000',
          current_member_consumed: '150000',
          partner_consumed: '0',
          remaining_amount: '0',
          percentage_used: '100',
          budget_status: 'near_limit',
        },
      ],
    });
    await expect(service.getMonthlyBudgetProgress('space-1', '2026-12-01')).resolves.toEqual([
      {
        budgetId: 'budget-1',
        coupleSpaceId: 'space-1',
        createdBy: 'user-1',
        ownerId: 'user-1',
        scope: 'personal',
        month: '2026-12-01',
        categoryId: null,
        categoryName: null,
        expenseScopeFilter: null,
        onlySmallExpenses: false,
        currencyCode: 'COP',
        amount: '150000',
        consumedAmount: '150000',
        currentMemberConsumed: '150000',
        partnerConsumed: '0',
        remainingAmount: '0',
        percentageUsed: '100',
        budgetStatus: 'near_limit',
      },
    ]);
    expect(rpc).toHaveBeenCalledWith('get_monthly_budget_progress', {
      p_couple_space_id: 'space-1',
      p_month: '2026-12-01',
    });
  });
});
