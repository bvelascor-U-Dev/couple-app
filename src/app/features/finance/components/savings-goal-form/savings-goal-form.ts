import {
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { CurrencyAmountInputComponent } from '../currency-amount-input/currency-amount-input.component';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import type {
  SavingsGoal,
  SavingsGoalScope,
  SavingsGoalVisibility,
} from '../../models/savings/savings-goals.model';

@Component({
  selector: 'app-savings-goal-form',
  imports: [ReactiveFormsModule, CurrencyAmountInputComponent],
  templateUrl: './savings-goal-form.html',
})
export class SavingsGoalForm implements OnInit {
  private readonly savingsService = inject(FinancialSavingsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly goalToEdit = input<SavingsGoal | null>(null);
  readonly isEditing = computed(() => this.goalToEdit() !== null);
  readonly goalSaved = output<SavingsGoal>();
  readonly cancelled = output<void>();
  readonly isSaving = signal(false);
  readonly saveErrorMessage = signal<string | null>(null);

  readonly goalForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(120)],
    }),
    targetAmount: new FormControl<number | null>(null, [
      Validators.required,
      Validators.min(0.0001),
    ]),
    targetDate: new FormControl('', { nonNullable: true }),
    openingAmount: new FormControl<number | null>(null, [Validators.min(0)]),
    scope: new FormControl<SavingsGoalScope>('personal', { nonNullable: true }),
    visibility: new FormControl<SavingsGoalVisibility>('couple', { nonNullable: true }),
  });

  ngOnInit(): void {
    this.goalForm.controls.scope.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((scope) => {
        if (scope === 'shared') this.goalForm.controls.visibility.setValue('couple');
      });

    const goal = this.goalToEdit();
    if (goal) {
      this.goalForm.patchValue({
        name: goal.name,
        targetAmount: Number(goal.targetAmount),
        targetDate: goal.targetDate ?? '',
        scope: goal.scope,
        visibility: goal.visibility,
      });
      this.goalForm.controls.scope.disable({ emitEvent: false });
    }
  }

  public onCancel(): void {
    if (!this.isSaving()) this.cancelled.emit();
  }

  public async onSave(): Promise<void> {
    if (this.isSaving()) return;
    this.saveErrorMessage.set(null);
    if (this.goalForm.invalid) {
      this.goalForm.markAllAsTouched();
      return;
    }

    const { name, targetAmount, targetDate, openingAmount, scope, visibility } =
      this.goalForm.getRawValue();
    const trimmedName = name.trim();
    if (!trimmedName) {
      this.goalForm.controls.name.setErrors({ required: true });
      this.goalForm.controls.name.markAsTouched();
      return;
    }
    if (targetAmount === null || !Number.isFinite(targetAmount) || targetAmount <= 0) {
      this.goalForm.controls.targetAmount.setErrors({ invalidAmount: true });
      this.goalForm.controls.targetAmount.markAsTouched();
      return;
    }

    const goal = this.goalToEdit();
    const initialAmount = openingAmount ?? 0;
    if (!goal && (!Number.isFinite(initialAmount) || initialAmount < 0)) {
      this.goalForm.controls.openingAmount.setErrors({ invalidAmount: true });
      this.goalForm.controls.openingAmount.markAsTouched();
      return;
    }

    const fields = {
      name: trimmedName,
      targetAmount,
      targetDate: targetDate || null,
      visibility: scope === 'shared' ? ('couple' as const) : visibility,
      status: goal?.status ?? ('active' as const),
    };

    this.isSaving.set(true);
    try {
      const saved = goal
        ? await this.savingsService.updateSavingsGoal(goal.id, fields)
        : await this.savingsService.createSavingsGoal({
            ...fields,
            scope,
            openingAmount: initialAmount,
          });
      this.goalSaved.emit(saved);
    } catch {
      this.saveErrorMessage.set('No fue posible guardar la meta. Inténtalo nuevamente.');
    } finally {
      this.isSaving.set(false);
    }
  }
}
