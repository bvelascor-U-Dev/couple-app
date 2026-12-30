import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FinancialCategory } from '../../models/categories/financial-category.model';
import { FinancialCategoryService } from '../../services/financial-category.service';
import { FinancialBudgetService } from '../../services/financial-budget.service';
import { ExpenseScope } from '../../models/transactions/financial-transaction.model';
import { FinancialBudgetInput } from '../../models/budgets/financial-budget.input';
import { FinancialBudget, FinancialBudgetScope } from '../../models/budgets/financial-budget.model';
import { CurrencyAmountInputComponent } from '../currency-amount-input/currency-amount-input.component';


@Component({
  selector: 'app-financial-budget-form',
  imports: [ReactiveFormsModule, CurrencyAmountInputComponent],
  templateUrl: './financial-budget-form.html',
})
export class FinancialBudgetForm implements OnInit {

  private readonly financialCategoryService = inject(FinancialCategoryService);
  private readonly financialBudgetService = inject(FinancialBudgetService);
  public readonly isLoadingCategories = signal(false);
  public readonly categories = signal<FinancialCategory[]>([]);
  public readonly isSaving = signal(false);
  public readonly errorCreateBudgetMessage = signal<string | null>(null);
  readonly budgetSaved = output<void>();
  readonly budgetToEdit = input<FinancialBudget | null>(null);
  readonly isEditing = computed(() => this.budgetToEdit() !== null);

  readonly budgetForm = new FormGroup({
    amount: new FormControl<number>(0,{
      nonNullable: true,
      validators: [Validators.required, Validators.min(1)],
    }),
    scope: new FormControl<FinancialBudgetScope>('personal', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    categoryId: new FormControl<string | null>(null),
    expenseScopeFilter: new FormControl<ExpenseScope | null>(null),
    onlySmallExpenses: new FormControl<boolean>(false,{
      nonNullable: true
    }),
    isActive: new FormControl<boolean>(true,{
      nonNullable: true
    })
  })

  public ngOnInit(): void {
    this.populateFormForEditing();
    void this.loadCategories();
  }

  private async loadCategories() {
    this.isLoadingCategories.set(true);
    try{
      const categories: FinancialCategory[] =
        await this.financialCategoryService.getCategories('expense');
      this.categories.set(categories);
    } catch{
      this.categories.set([]);
    } finally {
      this.isLoadingCategories.set(false);
    }
  }

  public async onSave(){
    if(this.isSaving()) return;

    this.errorCreateBudgetMessage.set(null);

    if(this.budgetForm.invalid) {
      this.budgetForm.markAllAsTouched();
      return;
    }

    const budgetData: FinancialBudgetInput = this.budgetForm.getRawValue();
    const budgetToEdit = this.budgetToEdit();
    this.isSaving.set(true);
    try{
      if (budgetToEdit) {
        await this.financialBudgetService.updateBudget(budgetToEdit.id, {
          amount: budgetData.amount,
          categoryId: budgetData.categoryId,
          expenseScopeFilter: budgetData.expenseScopeFilter,
          onlySmallExpenses: budgetData.onlySmallExpenses,
          isActive: budgetData.isActive,
        });
      } else {
        await this.financialBudgetService.createBudget(budgetData);
        this.budgetForm.reset({
          amount: 0,
          scope: 'personal',
          categoryId: null,
          expenseScopeFilter: null,
          onlySmallExpenses: false,
          isActive: true,
        });
      }
      this.budgetSaved.emit();
    } catch{
      this.errorCreateBudgetMessage.set('No fue posible guardar el presupuesto. Inténtalo nuevamente.');
    } finally {
      this.isSaving.set(false);
    }
  }
  private populateFormForEditing(): void {
    const budget = this.budgetToEdit();

    if (!budget) {
      return;
    }

    this.budgetForm.patchValue(
      {
        amount: Number(budget.amount),
        scope: budget.scope,
        categoryId: budget.categoryId,
        expenseScopeFilter: budget.expenseScopeFilter,
        onlySmallExpenses: budget.onlySmallExpenses,
        isActive: budget.isActive,
      },
      { emitEvent: false },
    );

    this.budgetForm.controls.scope.disable({ emitEvent: false });
  }
}
