import { TestBed } from '@angular/core/testing';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import { FinancialBudgetService } from './financial-budget.service';

describe('FinancialBudgetService', () => {
  it('should be available through dependency injection', () => {
    TestBed.configureTestingModule({
      providers: [
        FinancialBudgetService,
        { provide: SUPABASE_CLIENT, useValue: {} },
        { provide: AuthService, useValue: {} },
      ],
    });
    expect(TestBed.inject(FinancialBudgetService)).toBeTruthy();
  });
});
