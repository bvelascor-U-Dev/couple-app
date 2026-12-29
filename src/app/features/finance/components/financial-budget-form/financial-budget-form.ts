import { Component, inject, OnInit, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FinancialCategory } from '../../models/financial-category.model';
import { FinancialCategoryService } from '../../services/financial-category.service';
import { FinancialBudgetService } from '../../services/financial-budget.service';
import { ExpenseScope } from '../../models/financial-transaction.model';
import { FinancialBudgetInput } from '../../models/financial-budget.input';
import { FinancialBudgetScope } from '../../models/financial-budget.model';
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

    this.isSaving.set(true);
    try{
      await this.financialBudgetService.createBudget(budgetData);
      this.budgetForm.reset({
        amount: 0,
        scope: 'personal',
        categoryId: null,
        expenseScopeFilter: null,
        onlySmallExpenses: false,
        isActive: true
      });
      this.budgetSaved.emit();
    } catch{
      this.errorCreateBudgetMessage.set('Error creating budget');
    } finally {
      this.isSaving.set(false);
    }
  }
}
