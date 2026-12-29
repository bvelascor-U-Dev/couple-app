import { TestBed } from '@angular/core/testing';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { FinancialCategoryService } from './financial-category.service';

describe('FinancialCategoryService', () => {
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

  let service: FinancialCategoryService;

  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedUserId.mockReturnValue('user-1');

    TestBed.configureTestingModule({
      providers: [
        FinancialCategoryService,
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

    service = TestBed.inject(FinancialCategoryService);
  });

  it('should retrieve active categories of the requested transaction type and map them', async () => {
    const eqTransactionType = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'category-1',
          name: 'Alimentación',
          transaction_type: 'expense',
          is_active: true,
          sort_order: 2,
        },
      ],
      error: null,
    });
    const orderByName = vi.fn().mockReturnValue({ eq: eqTransactionType });
    const orderBySortOrder = vi.fn().mockReturnValue({ order: orderByName });
    const eqActive = vi.fn().mockReturnValue({ order: orderBySortOrder });
    const select = vi.fn().mockReturnValue({ eq: eqActive });

    from.mockReturnValue({ select });

    await expect(service.getCategories('expense')).resolves.toEqual([
      {
        id: 'category-1',
        name: 'Alimentación',
        transactionType: 'expense',
        isActive: true,
        sortOrder: 2,
      },
    ]);

    expect(requireAuthenticatedUserId).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('financial_categories');
    expect(eqTransactionType).toHaveBeenCalledWith('transaction_type', 'expense');
    expect(eqActive).toHaveBeenCalledWith('is_active', true);
    expect(orderBySortOrder).toHaveBeenCalledWith('sort_order');
    expect(orderByName).toHaveBeenCalledWith('name');
  });

  it('should retrieve active subcategories for the requested category and map them', async () => {
    const orderByName = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'subcategory-1',
          category_id: 'category-1',
          name: 'Mercado',
          is_system: true,
          is_active: true,
          sort_order: 1,
        },
      ],
      error: null,
    });
    const orderBySortOrder = vi.fn().mockReturnValue({ order: orderByName });
    const eqActive = vi.fn().mockReturnValue({ order: orderBySortOrder });
    const eqCategory = vi.fn().mockReturnValue({ eq: eqActive });
    const select = vi.fn().mockReturnValue({ eq: eqCategory });

    from.mockReturnValue({ select });

    await expect(service.getSubcategories('category-1')).resolves.toEqual([
      {
        id: 'subcategory-1',
        categoryId: 'category-1',
        name: 'Mercado',
        isSystem: true,
        isActive: true,
        sortOrder: 1,
      },
    ]);

    expect(requireAuthenticatedUserId).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('financial_subcategories');
    expect(eqCategory).toHaveBeenCalledWith('category_id', 'category-1');
    expect(eqActive).toHaveBeenCalledWith('is_active', true);
  });

  it('should propagate database errors', async () => {
    const databaseError = new Error('Database request failed');
    const eqTransactionType = vi.fn().mockResolvedValue({
      data: null,
      error: databaseError,
    });
    const orderByName = vi.fn().mockReturnValue({ eq: eqTransactionType });
    const orderBySortOrder = vi.fn().mockReturnValue({ order: orderByName });
    const eqActive = vi.fn().mockReturnValue({ order: orderBySortOrder });
    const select = vi.fn().mockReturnValue({ eq: eqActive });

    from.mockReturnValue({ select });

    await expect(service.getCategories('income')).rejects.toBe(databaseError);
  });
});
