import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import type { FinancialInvestment } from '../../models/investments/financial-investment.model';
import type { InvestmentCapitalContribution } from '../../models/investments/investment-capital-contribution.model';
import type { SavingsGoal } from '../../models/savings/savings-goals.model';
import type { SavingsGoalProgress } from '../../models/savings/savings-goals-progress.model';
import type { SavingsWithdrawal } from '../../models/savings/savings-withdrawal.model';
import { FinancialInvestmentsService } from '../../services/financial-investments.service';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { FinancialSavingsWithdrawalService } from '../../services/financial-savings-withdrawal.service';
import { CurrencyAmountInputComponent } from '../currency-amount-input/currency-amount-input.component';

@Component({
  selector: 'app-investment-capital-form',
  imports: [ReactiveFormsModule, CurrencyAmountInputComponent],
  templateUrl: './investment-capital-form.html',
})
export class InvestmentCapitalForm implements OnInit {
  private readonly investmentService = inject(FinancialInvestmentsService);
  private readonly savingsService = inject(FinancialSavingsService);
  private readonly withdrawalService = inject(FinancialSavingsWithdrawalService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);

  readonly investment = input.required<FinancialInvestment>();
  readonly contributionToEdit = input<InvestmentCapitalContribution | null>(null);
  readonly withdrawalToEdit = input<SavingsWithdrawal | null>(null);
  readonly cancelled = output<void>();
  readonly saved = output<void>();
  readonly isSaving = signal(false);
  readonly isLoadingGoals = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly goalsErrorMessage = signal<string | null>(null);
  readonly goals = signal<SavingsGoal[]>([]);
  readonly progress = signal<SavingsGoalProgress[]>([]);
  readonly currentUserId = signal<string | null>(null);
  readonly today = this.localDate(new Date());
  readonly isEditing = computed(() => !!this.contributionToEdit() || !!this.withdrawalToEdit());
  readonly availableGoals = computed(() => {
    const progressById = new Map(this.progress().map((item) => [item.goalId, item]));
    return this.goals().filter((goal) =>
      (goal.scope === 'shared' || goal.createdBy === this.currentUserId()) &&
      (goal.status !== 'archived' || goal.id === this.withdrawalToEdit()?.goalId) &&
      (Number(progressById.get(goal.id)?.savedToDate ?? 0) > 0 || goal.id === this.withdrawalToEdit()?.goalId),
    ).map((goal) => ({ goal, availableAmount: Number(progressById.get(goal.id)?.savedToDate ?? 0) }));
  });

  readonly capitalForm = new FormGroup({
    source: new FormControl<'own' | 'savings'>('own', { nonNullable: true }),
    goalId: new FormControl<string | null>(null),
    amount: new FormControl<number | null>(null, { validators: [Validators.required, Validators.min(1)] }),
    effectiveDate: new FormControl(this.today, { nonNullable: true, validators: [Validators.required] }),
    concept: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(180)] }),
  });

  ngOnInit(): void {
    const contribution = this.contributionToEdit();
    const withdrawal = this.withdrawalToEdit();
    if (contribution || withdrawal) {
      this.capitalForm.patchValue({
        source: withdrawal ? 'savings' : 'own',
        goalId: withdrawal?.goalId ?? null,
        amount: Number((contribution ?? withdrawal)!.amount),
        effectiveDate: (contribution ?? withdrawal)!.effectiveDate,
        concept: (contribution ?? withdrawal)!.concept ?? '',
      });
    }
    if (!contribution) void this.loadGoals();
  }

  public async loadGoals(): Promise<void> {
    this.isLoadingGoals.set(true);
    this.goalsErrorMessage.set(null);
    try {
      const overview = await this.coupleSpaceService.getCurrentCoupleSpace();
      if (!overview) throw new Error('Couple space not found.');
      this.currentUserId.set(overview.membership.userId);
      const [goals, progress] = await Promise.all([
        this.savingsService.getSavingsGoals(overview.coupleSpace.id),
        this.savingsService.getSavingsGoalProgress(overview.coupleSpace.id),
      ]);
      this.goals.set(goals);
      this.progress.set(progress);
    } catch {
      this.goalsErrorMessage.set('No fue posible cargar las metas de ahorro.');
    } finally {
      this.isLoadingGoals.set(false);
    }
  }

  public async onSave(): Promise<void> {
    if (this.isSaving()) return;
    this.errorMessage.set(null);
    if (this.capitalForm.invalid) {
      this.capitalForm.markAllAsTouched();
      return;
    }
    const { source, goalId, amount, effectiveDate, concept } = this.capitalForm.getRawValue();
    if (amount === null) return;
    const parsedDate = new Date(`${effectiveDate}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) ||
        !Number.isFinite(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== effectiveDate ||
        effectiveDate < this.investment().startDate || effectiveDate > this.today) {
      this.errorMessage.set('Selecciona una fecha válida entre el inicio de la inversión y hoy.');
      return;
    }
    if (source === 'savings') {
      const selected = this.availableGoals().find((item) => item.goal.id === goalId);
      const withdrawal = this.withdrawalToEdit();
      const available = (selected?.availableAmount ?? 0) +
        (withdrawal?.goalId === goalId ? Number(withdrawal.amount) : 0);
      if (this.isLoadingGoals() || this.goalsErrorMessage() || !selected ||
          selected.goal.status === 'archived' || amount > available) {
        this.errorMessage.set('Selecciona una meta activa con saldo suficiente.');
        return;
      }
    }

    this.isSaving.set(true);
    try {
      const details = { amount, effectiveDate, concept: concept.trim() || null };
      if (this.contributionToEdit()) {
        await this.investmentService.updateInvestmentCapitalContribution(this.contributionToEdit()!.id, details);
      } else if (this.withdrawalToEdit()) {
        await this.withdrawalService.updateSavingsWithdrawal(this.withdrawalToEdit()!.id, details);
      } else if (source === 'savings') {
        await this.withdrawalService.createSavingsWithdrawal({
          ...details,
          goalId: goalId!,
          financialTransactionId: null,
          investmentId: this.investment().id,
          investmentCapitalKind: 'additional',
        });
      } else {
        await this.investmentService.createInvestmentCapitalContribution({
          ...details,
          investmentId: this.investment().id,
          capitalKind: 'additional',
        });
      }
      this.saved.emit();
    } catch {
      this.errorMessage.set('No fue posible guardar el aporte. Revisa el saldo y la fecha e inténtalo nuevamente.');
    } finally {
      this.isSaving.set(false);
    }
  }

  public onCancel(): void {
    if (!this.isSaving()) this.cancelled.emit();
  }

  private localDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}
