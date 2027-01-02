import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import type { FinancialInvestmentInput } from '../../models/investments/financial-investment.input';
import type { FinancialInvestment, FinancialInvestmentScope } from '../../models/investments/financial-investment.model';
import type { SavingsGoal } from '../../models/savings/savings-goals.model';
import type { SavingsGoalProgress } from '../../models/savings/savings-goals-progress.model';
import { FinancialInvestmentsService } from '../../services/financial-investments.service';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { CurrencyAmountInputComponent } from '../currency-amount-input/currency-amount-input.component';

@Component({
  selector: 'app-financial-investment-form',
  imports: [ReactiveFormsModule, CurrencyAmountInputComponent],
  templateUrl: './financial-investment-form.html',
})
export class FinancialInvestmentForm implements OnInit {
  private readonly investmentService = inject(FinancialInvestmentsService);
  private readonly savingsService = inject(FinancialSavingsService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);

  readonly investmentToEdit = input<FinancialInvestment | null>(null);
  readonly isEditing = computed(() => this.investmentToEdit() !== null);
  readonly investmentSaved = output<FinancialInvestment>();
  readonly cancelled = output<void>();
  readonly isSaving = signal(false);
  readonly saveErrorMessage = signal<string | null>(null);
  readonly isLoadingGoals = signal(false);
  readonly goalsErrorMessage = signal<string | null>(null);
  readonly savingsGoals = signal<SavingsGoal[]>([]);
  readonly savingsProgress = signal<SavingsGoalProgress[]>([]);
  readonly currentUserId = signal<string | null>(null);
  readonly currencyCode = signal('COP');
  readonly today = this.localDate(new Date());

  readonly availableGoals = computed(() => {
    const progressById = new Map(this.savingsProgress().map((item) => [item.goalId, item]));
    return this.savingsGoals()
      .filter((goal) =>
        goal.status !== 'archived' &&
        (goal.scope === 'shared' || goal.createdBy === this.currentUserId()) &&
        Number(progressById.get(goal.id)?.savedToDate ?? 0) > 0,
      )
      .map((goal) => ({ goal, availableAmount: Number(progressById.get(goal.id)!.savedToDate) }));
  });

  readonly investmentForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(120)],
    }),
    description: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(1000)] }),
    startDate: new FormControl(this.today, { nonNullable: true, validators: [Validators.required] }),
    scope: new FormControl<FinancialInvestmentScope>('personal', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    useOwnMoney: new FormControl(false, { nonNullable: true }),
    ownAmount: new FormControl<number | null>(null),
    useLoan: new FormControl(false, { nonNullable: true }),
    financedAmount: new FormControl<number | null>(null),
    useSavings: new FormControl(false, { nonNullable: true }),
    savingsGoalId: new FormControl('', { nonNullable: true }),
    savingsAmount: new FormControl<number | null>(null),
  });

  ngOnInit(): void {
    const investment = this.investmentToEdit();
    if (investment) {
      this.investmentForm.patchValue({
        name: investment.name,
        description: investment.description ?? '',
        startDate: investment.startDate,
        scope: investment.scope,
      }, { emitEvent: false });
      this.investmentForm.controls.scope.disable({ emitEvent: false });
      return;
    }
    void this.loadSavingsGoals();
  }

  private localDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  public async loadSavingsGoals(): Promise<void> {
    this.isLoadingGoals.set(true);
    this.goalsErrorMessage.set(null);
    try {
      const overview = await this.coupleSpaceService.getCurrentCoupleSpace();
      if (!overview) {
        throw new Error('Couple space not found.');
      }
      this.currentUserId.set(overview.membership.userId);
      this.currencyCode.set(overview.coupleSpace.currencyCode);
      const [goals, progress] = await Promise.all([
        this.savingsService.getSavingsGoals(overview.coupleSpace.id),
        this.savingsService.getSavingsGoalProgress(overview.coupleSpace.id),
      ]);
      this.savingsGoals.set(goals);
      this.savingsProgress.set(progress);
    } catch {
      this.goalsErrorMessage.set('No fue posible cargar las metas de ahorro. Inténtalo nuevamente.');
    } finally {
      this.isLoadingGoals.set(false);
    }
  }

  public onCancel(): void {
    if (!this.isSaving()) this.cancelled.emit();
  }

  public async onSave(): Promise<void> {
    if (this.isSaving()) return;
    this.saveErrorMessage.set(null);
    if (this.investmentForm.invalid) {
      this.investmentForm.markAllAsTouched();
      return;
    }

    const values = this.investmentForm.getRawValue();
    const name = values.name.trim();
    const description = values.description.trim() || null;
    if (!name) {
      this.investmentForm.controls.name.setErrors({ required: true });
      this.investmentForm.controls.name.markAsTouched();
      return;
    }
    const parsedDate = new Date(`${values.startDate}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.startDate) ||
        !Number.isFinite(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== values.startDate ||
        values.startDate > this.today) {
      this.investmentForm.controls.startDate.setErrors({ invalidDate: true });
      this.investmentForm.controls.startDate.markAsTouched();
      return;
    }

    const investment = this.investmentToEdit();
    let input: FinancialInvestmentInput | null = null;
    if (!investment) {
      const ownAmount = values.useOwnMoney ? values.ownAmount : 0;
      const financedAmount = values.useLoan ? values.financedAmount : 0;
      const savingsAmount = values.useSavings ? values.savingsAmount : 0;
      if ((values.useOwnMoney && (!Number.isFinite(ownAmount) || ownAmount === null || ownAmount <= 0)) ||
          (values.useLoan && (!Number.isFinite(financedAmount) || financedAmount === null || financedAmount <= 0)) ||
          (values.useSavings && (!Number.isFinite(savingsAmount) || savingsAmount === null || savingsAmount <= 0))) {
        this.saveErrorMessage.set('Ingresa un monto mayor que cero para cada fuente de capital seleccionada.');
        return;
      }
      if (!values.useOwnMoney && !values.useLoan && !values.useSavings) {
        this.saveErrorMessage.set('Selecciona al menos una fuente de capital.');
        return;
      }
      const selectedGoal = this.availableGoals().find((item) => item.goal.id === values.savingsGoalId);
      if (values.useSavings && (!selectedGoal || savingsAmount! > selectedGoal.availableAmount)) {
        this.saveErrorMessage.set('Selecciona una meta con saldo suficiente para el monto indicado.');
        return;
      }
      input = {
        name,
        description,
        startDate: values.startDate,
        scope: values.scope,
        ownAmount: ownAmount ?? 0,
        financedAmount: financedAmount ?? 0,
        savingsGoalId: values.useSavings ? values.savingsGoalId : null,
        savingsAmount: savingsAmount ?? 0,
      };
    }

    this.isSaving.set(true);
    try {
      const saved = investment
        ? await this.investmentService.updateInvestment(investment.id, { name, description, startDate: values.startDate })
        : await this.investmentService.createInvestment(input!);
      this.investmentSaved.emit(saved);
    } catch {
      this.saveErrorMessage.set('No fue posible guardar la inversión. Revisa los montos y la fecha e inténtalo nuevamente.');
    } finally {
      this.isSaving.set(false);
    }
  }
}
