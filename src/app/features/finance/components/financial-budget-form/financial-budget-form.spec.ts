import { TestBed } from '@angular/core/testing';
import { FinancialBudgetService } from '../../services/financial-budget.service';
import { FinancialCategoryService } from '../../services/financial-category.service';
import { FinancialBudgetForm } from './financial-budget-form';

describe('FinancialBudgetForm', () => {
  const createBudget = vi.fn();
  const updateBudget = vi.fn();

  beforeEach(async () => {
    vi.resetAllMocks();
    await TestBed.configureTestingModule({
      imports: [FinancialBudgetForm],
      providers: [
        { provide: FinancialBudgetService, useValue: { createBudget, updateBudget } },
        {
          provide: FinancialCategoryService,
          useValue: { getCategories: vi.fn().mockResolvedValue([]) },
        },
      ],
    }).compileComponents();
  });

  it('should validate, keep entered values on failure and emit only after a successful creation', async () => {
    const fixture = TestBed.createComponent(FinancialBudgetForm);
    const component = fixture.componentInstance;
    const saved = vi.fn();
    component.budgetSaved.subscribe(saved);
    fixture.detectChanges();
    await fixture.whenStable();
    await component.onSave();
    expect(component.budgetForm.controls.amount.touched).toBe(true);
    expect(createBudget).not.toHaveBeenCalled();
    component.budgetForm.patchValue({ amount: 150000, onlySmallExpenses: true });
    createBudget.mockRejectedValueOnce(new Error('Request failed'));
    await component.onSave();
    expect(component.errorCreateBudgetMessage()).toBeTruthy();
    expect(component.budgetForm.controls.amount.value).toBe(150000);
    expect(saved).not.toHaveBeenCalled();
    createBudget.mockResolvedValueOnce({ id: 'budget-1' });
    await component.onSave();
    expect(createBudget).toHaveBeenLastCalledWith({
      amount: 150000,
      scope: 'personal',
      categoryId: null,
      expenseScopeFilter: null,
      onlySmallExpenses: true,
      isActive: true,
    });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(component.isSaving()).toBe(false);
  });

  it('should prefill an existing budget, lock its scope and update without sending ownership fields', async () => {
    const fixture = TestBed.createComponent(FinancialBudgetForm);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('budgetToEdit', {
      id: 'budget-1',
      coupleSpaceId: 'space-1',
      createdBy: 'user-1',
      ownerId: null,
      scope: 'shared',
      amount: '150000',
      currencyCode: 'COP',
      categoryId: null,
      expenseScopeFilter: 'shared',
      onlySmallExpenses: true,
      isActive: true,
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
    });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.budgetForm.controls.amount.value).toBe(150000);
    expect(component.budgetForm.controls.scope.disabled).toBe(true);
    component.budgetForm.controls.amount.setValue(200000);
    updateBudget.mockResolvedValue({ id: 'budget-1' });
    const saved = vi.fn();
    component.budgetSaved.subscribe(saved);
    await component.onSave();
    expect(updateBudget).toHaveBeenCalledWith('budget-1', {
      amount: 200000,
      categoryId: null,
      expenseScopeFilter: 'shared',
      onlySmallExpenses: true,
      isActive: true,
    });
    expect(createBudget).not.toHaveBeenCalled();
    expect(saved).toHaveBeenCalledTimes(1);
  });
});
