import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { FinancialBudgetForm } from '../../components/financial-budget-form/financial-budget-form';
import { FinancialBudgetService } from '../../services/financial-budget.service';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import { FinancialBudget } from '../../models/budgets/financial-budget.model';
import { FinancialBudgetProgress } from '../../models/budgets/financial-budget-progress.model';

@Component({
  selector: 'app-finacial-budgets-page',
  imports: [FinancialBudgetForm, CurrencyPipe, DecimalPipe],
  templateUrl: './finacial-budgets-page.html',
})
export class FinacialBudgetsPage implements OnInit {
  private readonly financialBudgetService = inject(FinancialBudgetService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);
  private readonly destroyRef = inject(DestroyRef);
  private successMessageTimeout: ReturnType<typeof setTimeout> | null = null;

  readonly isCreatingBudget = signal(false);
  readonly selectedBudgetForEditing = signal<FinancialBudget | null>(null);
  readonly selectedBudgetForDeletion = signal<FinancialBudget | null>(null);
  readonly isEditingBudget = computed(() => this.selectedBudgetForEditing() !== null);
  readonly isDeletingBudget = signal(false);
  readonly editBudgetErrorMessage = signal<string | null>(null);
  readonly deleteBudgetErrorMessage = signal<string | null>(null);
  readonly actionSuccessMessage = signal<string | null>(null);
  readonly budgets = signal<FinancialBudget[]>([]);
  readonly progressBudgets = signal<FinancialBudgetProgress[]>([]);
  readonly isLoadingBudgets = signal(false);
  readonly errorLoadingBudgetsMessage = signal<string | null>(null);
  readonly selectedMonth = signal<string>(this.getCurrentMonth());
  readonly selectedScope = signal<'all' | 'personal' | 'shared'>('all');
  readonly visibleBudgets = computed(() => {
    const scope = this.selectedScope();
    const budgets = this.budgets();

    if (scope === 'all') {
      return budgets;
    }

    return budgets.filter((budget) => budget.scope === scope);
  });

  readonly selectedMonthLabel = computed(() => {
    const [year, month] = this.selectedMonth().split('-').map(Number);
    return new Intl.DateTimeFormat('es-CO', { month: 'short', year: 'numeric' })
      .format(new Date(year, month - 1, 1));
  });

  readonly budgetRows = computed(() => {
    const progressById = new Map(this.progressBudgets().map((item) => [item.budgetId, item]));
    return this.visibleBudgets().map((budget) => {
      const progress = budget.isActive ? progressById.get(budget.id) : undefined;
      const percentage = Number(progress?.percentageUsed ?? 0);
      return {
        budget,
        progress,
        percentage,
        barValue: Math.min(100, Math.max(0, percentage)),
        title: budget.categoryId
          ? progress?.categoryName ?? 'Por categoría'
          : budget.onlySmallExpenses ? 'Gastos hormiga' : 'General',
      };
    });
  });

  public async ngOnInit(): Promise<void> {
    this.destroyRef.onDestroy(() => {
      if (this.successMessageTimeout !== null) {
        clearTimeout(this.successMessageTimeout);
      }
    });
    await this.loadBudgets();
  }

  private getCurrentMonth(): string {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}-01`;
  }

  public async loadBudgets(): Promise<void> {
    this.isLoadingBudgets.set(true);
    this.errorLoadingBudgetsMessage.set(null);
    try{

      const coupleSpace = await this.coupleSpaceService.getCurrentCoupleSpace();
      if(!coupleSpace){
        this.errorLoadingBudgetsMessage.set('No couple space found');
        return;
      }
      const[ budgets, progressBudgets] = await Promise.all([
        this.financialBudgetService.getBudgets(coupleSpace.coupleSpace.id),
        this.financialBudgetService.getMonthlyBudgetProgress(coupleSpace.coupleSpace.id, this.selectedMonth())
      ]);
      this.budgets.set(budgets);
      this.progressBudgets.set(progressBudgets);

    } catch{
      this.errorLoadingBudgetsMessage.set('Error loading budgets');
    } finally {
      this.isLoadingBudgets.set(false);
    }
  }

  public async onBudgetSaved(): Promise<void> {
    const wasEditing = this.selectedBudgetForEditing() !== null;
    this.isCreatingBudget.set(false);
    this.selectedBudgetForEditing.set(null);
    await this.loadBudgets();
    this.showActionSuccessMessage(wasEditing
      ? 'El presupuesto se actualizó correctamente.'
      : 'El presupuesto se creó correctamente.');
  }

  public async changeMonth(direction: -1 | 1): Promise<void> {
    if (this.isLoadingBudgets()) {
      return;
    }

    const [year, month] = this.selectedMonth().split('-').map(Number);
    const nextDate = new Date(year, month - 1 + direction, 1);
    const nextYear = nextDate.getFullYear();
    const nextMonth = String(nextDate.getMonth() + 1).padStart(2, '0');

    this.selectedMonth.set(`${nextYear}-${nextMonth}-01`);
    await this.loadBudgets();
  }

  public onRequestEditBudget(budget: FinancialBudget): void {
    this.selectedBudgetForEditing.set(budget);
    this.editBudgetErrorMessage.set(null);
  }

  public onRequestDeleteBudget(budget: FinancialBudget): void {
    if (this.isDeletingBudget()) {
      return;
    }

    this.deleteBudgetErrorMessage.set(null);
    this.selectedBudgetForDeletion.set(budget);
  }

  public onCloseDeleteBudget(): void {
    if (this.isDeletingBudget()) {
      return;
    }

    this.selectedBudgetForDeletion.set(null);
    this.deleteBudgetErrorMessage.set(null);
  }

  public async confirmDeleteBudget(): Promise<void> {
    const budget = this.selectedBudgetForDeletion();
    if (!budget || this.isDeletingBudget()) {
      return;
    }

    this.deleteBudgetErrorMessage.set(null);
    this.isDeletingBudget.set(true);

    try {
      await this.financialBudgetService.deleteBudget(budget.id);
      this.selectedBudgetForDeletion.set(null);
      await this.loadBudgets();
      this.showActionSuccessMessage('El presupuesto se eliminó correctamente.');
    } catch {
      this.deleteBudgetErrorMessage.set('No fue posible eliminar el presupuesto. Inténtalo nuevamente.');
    } finally {
      this.isDeletingBudget.set(false);
    }
  }

  private showActionSuccessMessage(message: string): void {
    if (this.successMessageTimeout !== null) {
      clearTimeout(this.successMessageTimeout);
    }
    this.actionSuccessMessage.set(message);
    this.successMessageTimeout = setTimeout(() => {
      this.actionSuccessMessage.set(null);
      this.successMessageTimeout = null;
    }, 5000);
  }

}







