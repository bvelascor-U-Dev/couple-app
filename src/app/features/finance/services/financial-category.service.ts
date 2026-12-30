import { inject, Service } from '@angular/core';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { TransactionType } from '../models/transactions/financial-transaction.model';
import { FinancialCategory } from '../models/categories/financial-category.model';
import { FinancialSubcategory } from '../models/categories/financial-subcategory.model';

interface FinancialCategoryRow {
  id: string;
  name: string;
  transaction_type: TransactionType;
  is_active: boolean;
  sort_order: number;
}

interface FinancialSubcategoryRow {
  id: string;
  category_id: string;
  name: string;
  is_system: boolean;
  is_active: boolean;
  sort_order: number;
}

@Service()
export class FinancialCategoryService {
  private readonly supabase = inject(SUPABASE_CLIENT);

  private readonly authService = inject(AuthService);

  public async getCategories(transactionType?: TransactionType): Promise<FinancialCategory[]> {
    this.authService.requireAuthenticatedUserId();

    let categoryQuery = this.supabase
      .from('financial_categories')
      .select('id,name,transaction_type,is_active,sort_order')
      .eq('is_active', true)
      .order('sort_order')
      .order('name');

    if (transactionType !== undefined) {
      categoryQuery = categoryQuery.eq('transaction_type', transactionType);
    }

    const { data, error } = await categoryQuery;

    if (error) {
      throw error;
    }

    const categoryRows = (data ?? []) as FinancialCategoryRow[];

    return categoryRows.map((category) => ({
      id: category.id,
      name: category.name,
      transactionType: category.transaction_type,
      isActive: category.is_active,
      sortOrder: category.sort_order,
    }));
  }

  public async getSubcategories(categoryId: string): Promise<FinancialSubcategory[]> {
    this.authService.requireAuthenticatedUserId();

    const { data, error } = await this.supabase
      .from('financial_subcategories')
      .select('id,category_id,name,is_system,is_active,sort_order')
      .eq('category_id', categoryId)
      .eq('is_active', true)
      .order('sort_order')
      .order('name');

    if (error) {
      throw error;
    }

    const subCategoryRows = (data ?? []) as FinancialSubcategoryRow[];

    return subCategoryRows.map((subcategory) => ({
      id: subcategory.id,
      categoryId: subcategory.category_id,
      name: subcategory.name,
      isSystem: subcategory.is_system,
      isActive: subcategory.is_active,
      sortOrder: subcategory.sort_order,
    }));
  }
}
