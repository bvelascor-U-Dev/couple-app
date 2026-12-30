import { Component, inject, OnInit, output, signal } from '@angular/core';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import { AuthService } from '../../../auth/services/auth.service';
import { CurrencyAmountInputComponent } from '../currency-amount-input/currency-amount-input.component';
import type { SavingsGoal } from '../../models/savings/savings-goals.model';
import type { SavingsContribution } from '../../models/savings/savings-contributions.model';
import { FormControl, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { SavingsContributionInput } from '../../models/savings/savings-contribution-input.model';

@Component({
  selector: 'app-savings-contribution-form',
  imports: [ReactiveFormsModule, CurrencyAmountInputComponent],
  templateUrl: './savings-contribution-form.html',
})
export class SavingsContributionForm implements OnInit {

  private readonly financialSavingsService = inject(FinancialSavingsService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);
  private readonly authService = inject(AuthService);

  readonly goals = signal<SavingsGoal[]>([]);
  readonly isLoadingGoals = signal(false);
  readonly contributionSaved = output<SavingsContribution>();

  public readonly loadErrorMessage = signal<string | null>(null);
  public readonly isSaving = signal(false);
  public readonly saveErrorMessage = signal<string | null>(null);
  public readonly successMessage = signal<string | null>(null);

  readonly savingsContributionForm = new FormGroup({
    goalId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),

    amount: new FormControl<number | null>(null, [
      Validators.required,
      Validators.min(0.0001),
    ]),

    effectiveDate: new FormControl(this.currentLocalDate(), {
      nonNullable: true,
      validators: [Validators.required],
    }),

    concept: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(180)],
    }),
  });

  public ngOnInit(): void {
    void this.loadGoals();
  }

  public async loadGoals(): Promise<void> {
    this.isLoadingGoals.set(true);
    this.loadErrorMessage.set(null);
    try {
      const userId = this.authService.requireAuthenticatedUserId();
      const overview = await this.coupleSpaceService.getCurrentCoupleSpace();
      if (!overview) {
        this.goals.set([]);
        this.loadErrorMessage.set('Necesitas un espacio de pareja para registrar un aporte.');
        return;
      }
      const goals = await this.financialSavingsService.getSavingsGoals(overview.coupleSpace.id);
      this.goals.set(goals.filter((goal) => goal.status === 'active' && (goal.scope === 'shared' || goal.createdBy === userId)));
    } catch {
      this.goals.set([]);
      this.loadErrorMessage.set('No fue posible cargar las metas. Inténtalo nuevamente.');
    } finally {
      this.isLoadingGoals.set(false);
    }
  }

  public async onSave(): Promise<void>{
    if(this.isSaving() || this.isLoadingGoals() || this.loadErrorMessage()){
      return;
    }

    this.saveErrorMessage.set(null);

    if(this.savingsContributionForm.invalid){
      this.savingsContributionForm.markAllAsTouched();
      return;
    }
    this.successMessage.set(null);

    const { goalId, amount, effectiveDate, concept } =
      this.savingsContributionForm.getRawValue();

    if (amount === null || !Number.isFinite(amount) || amount <= 0) {
      this.savingsContributionForm.controls.amount.setErrors({ invalidAmount: true });
      this.savingsContributionForm.controls.amount.markAsTouched();
      return;
    }

    if (!this.goals().some((goal) => goal.id === goalId)) {
      this.saveErrorMessage.set('Selecciona una meta activa disponible.');
      return;
    }

    const savingsContributionData: SavingsContributionInput = {
      goalId,
      amount,
      effectiveDate,
      concept: concept.trim() || null,
    };

    this.isSaving.set(true);
    try {
      const saved = await this.financialSavingsService.createSavingsContribution(savingsContributionData);
      this.savingsContributionForm.reset({ goalId: '', amount: null, effectiveDate: this.currentLocalDate(), concept: '' });
      this.successMessage.set('El aporte se registró correctamente.');
      this.contributionSaved.emit(saved);
    } catch {
      this.saveErrorMessage.set('No fue posible guardar el aporte. Inténtalo nuevamente.');
    } finally {
      this.isSaving.set(false);
    }
  }

  private currentLocalDate(): string {
    const today = new Date();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${today.getFullYear()}-${month}-${day}`;
  }
}
