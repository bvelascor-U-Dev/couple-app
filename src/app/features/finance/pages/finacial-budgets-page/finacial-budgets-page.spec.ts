import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import { FinancialBudgetService } from '../../services/financial-budget.service';
import { FinancialCategoryService } from '../../services/financial-category.service';
import type { FinancialBudget } from '../../models/budgets/financial-budget.model';
import { FinacialBudgetsPage } from './finacial-budgets-page';

registerLocaleData(localeEs, 'es-CO');

describe('FinacialBudgetsPage', () => {
  const deleteBudget = vi.fn();
  const getBudgets = vi.fn();
  const getMonthlyBudgetProgress = vi.fn();
  const budget: FinancialBudget = {
    id: 'budget-1',
    coupleSpaceId: 'space-1',
    createdBy: 'user-1',
    ownerId: 'user-1',
    scope: 'personal',
    amount: '150000',
    currencyCode: 'COP',
    categoryId: null,
    expenseScopeFilter: null,
    onlySmallExpenses: false,
    isActive: true,
    createdAt: '2026-12-01',
    updatedAt: '2026-12-01',
  };
  let fixture: ComponentFixture<FinacialBudgetsPage>;
  let component: FinacialBudgetsPage;

  beforeEach(async () => {
    vi.resetAllMocks();
    getBudgets.mockResolvedValue([budget]);
    getMonthlyBudgetProgress.mockResolvedValue([
      {
        budgetId: budget.id,
        percentageUsed: '20',
        consumedAmount: '30000',
        currencyCode: 'COP',
        budgetStatus: 'positive',
        categoryName: null,
      },
    ]);
    await TestBed.configureTestingModule({
      imports: [FinacialBudgetsPage],
      providers: [
        {
          provide: FinancialBudgetService,
          useValue: { deleteBudget, getBudgets, getMonthlyBudgetProgress },
        },
        {
          provide: FinancialCategoryService,
          useValue: { getCategories: vi.fn().mockResolvedValue([]) },
        },
        {
          provide: CoupleSpaceService,
          useValue: {
            getCurrentCoupleSpace: vi.fn().mockResolvedValue({ coupleSpace: { id: 'space-1' } }),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(FinacialBudgetsPage);
    component = fixture.componentInstance;
    component.selectedMonth.set('2026-12-01');
    fixture.detectChanges();
    await vi.waitFor(() => expect(component.isLoadingBudgets()).toBe(false));
    fixture.detectChanges();
  });

  it('should load and filter budgets, request the next month across a year boundary and show a load error', async () => {
    expect(getBudgets).toHaveBeenCalledWith('space-1');
    expect(getMonthlyBudgetProgress).toHaveBeenCalledWith('space-1', '2026-12-01');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('En control');
    component.selectedScope.set('shared');
    fixture.detectChanges();
    expect(component.visibleBudgets()).toEqual([]);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'No hay presupuestos con este alcance.',
    );
    component.selectedScope.set('all');
    await component.changeMonth(1);
    expect(component.selectedMonth()).toBe('2027-01-01');
    expect(getMonthlyBudgetProgress).toHaveBeenLastCalledWith('space-1', '2027-01-01');
    getBudgets.mockRejectedValueOnce(new Error('Network error'));
    await component.loadBudgets();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'No fue posible cargar los presupuestos',
    );
    expect(component.isLoadingBudgets()).toBe(false);
  });

  it('should open the selected budget for editing and refresh after saving', async () => {
    component.onRequestEditBudget(budget);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.isEditingBudget()).toBe(true);
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[aria-label="Editar presupuesto"]'),
    ).not.toBeNull();
    getBudgets.mockClear();
    getMonthlyBudgetProgress.mockClear();
    await component.onBudgetSaved();
    expect(component.selectedBudgetForEditing()).toBeNull();
    expect(getBudgets).toHaveBeenCalledTimes(1);
    expect(getMonthlyBudgetProgress).toHaveBeenCalledTimes(1);
    expect(component.actionSuccessMessage()).toContain('se actualizó correctamente');
  });

  it('should require deletion confirmation, retain errors for retry and refresh on success', async () => {
    component.onRequestDeleteBudget(budget);
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="alertdialog"]'),
    ).not.toBeNull();
    expect(deleteBudget).not.toHaveBeenCalled();
    component.onCloseDeleteBudget();
    expect(component.selectedBudgetForDeletion()).toBeNull();
    component.onRequestDeleteBudget(budget);
    deleteBudget.mockRejectedValueOnce(new Error('Request failed'));
    await component.confirmDeleteBudget();
    expect(component.selectedBudgetForDeletion()).toEqual(budget);
    expect(component.deleteBudgetErrorMessage()).toBeTruthy();
    expect(component.isDeletingBudget()).toBe(false);
    getBudgets.mockClear();
    deleteBudget.mockResolvedValueOnce(undefined);
    vi.useFakeTimers();
    try {
      await component.confirmDeleteBudget();
      expect(deleteBudget).toHaveBeenLastCalledWith('budget-1');
      expect(component.selectedBudgetForDeletion()).toBeNull();
      expect(getBudgets).toHaveBeenCalledTimes(1);
      expect(component.actionSuccessMessage()).toContain('se eliminó correctamente');
      vi.advanceTimersByTime(4999);
      expect(component.actionSuccessMessage()).toContain('se eliminó correctamente');
      vi.advanceTimersByTime(1);
      expect(component.actionSuccessMessage()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
