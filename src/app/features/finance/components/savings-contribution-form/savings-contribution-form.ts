import { Component, DestroyRef, inject, input, OnInit, output, signal } from '@angular/core';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { FinancialSavingsRecurrenceService } from '../../services/financial-savings-recurrence.service';
import type { RecurrenceFrequencyUnit } from '../../models/recurrence/recurring-transaction.input';
import type { SavingsRecurrenceSchedule } from '../../models/savings/savings-recurrence-schedule.model';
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
  private readonly recurrenceService = inject(FinancialSavingsRecurrenceService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);
  private readonly authService = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private successMessageTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.successMessageTimeout !== null) clearTimeout(this.successMessageTimeout);
    });
  }

  readonly goals = signal<SavingsGoal[]>([]);
  readonly isLoadingGoals = signal(false);
  readonly contributionSaved = output<SavingsContribution>();
  readonly recurrenceSaved = output<void>();
  readonly initialGoalId = input<string | null>(null);
  readonly contributionToEdit = input<SavingsContribution | null>(null);
  readonly recurrenceToEdit = input<SavingsRecurrenceSchedule | null>(null);
  readonly editingGoalName = input('');
  readonly cancelled = output<void>();

  public readonly loadErrorMessage = signal<string | null>(null);
  public readonly isSaving = signal(false);
  public readonly saveErrorMessage = signal<string | null>(null);
  public readonly successMessage = signal<string | null>(null);
  readonly weekdays = [
    { value: 1, label: 'L', name: 'Lunes' }, { value: 2, label: 'M', name: 'Martes' },
    { value: 3, label: 'M', name: 'Miércoles' }, { value: 4, label: 'J', name: 'Jueves' },
    { value: 5, label: 'V', name: 'Viernes' }, { value: 6, label: 'S', name: 'Sábado' },
    { value: 7, label: 'D', name: 'Domingo' },
  ] as const;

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
    isRecurring: new FormControl(false, { nonNullable: true }),
    frequencyUnit: new FormControl<RecurrenceFrequencyUnit>('monthly', { nonNullable: true }),
    intervalCount: new FormControl<number | null>(1),
    endDate: new FormControl('', { nonNullable: true }),
    weekDays: new FormControl<number[]>([], { nonNullable: true }),
  });

  public ngOnInit(): void {
    const contribution = this.contributionToEdit();
    if (contribution) {
      this.savingsContributionForm.patchValue({ goalId: contribution.goalId, amount: Number(contribution.amount), effectiveDate: contribution.effectiveDate, concept: contribution.concept ?? '' });
      const recurrence = this.recurrenceToEdit();
      if (recurrence) {
        this.savingsContributionForm.patchValue({ amount: Number(recurrence.template.amount), concept: recurrence.template.concept ?? '', effectiveDate: recurrence.selectedDate, isRecurring: true, frequencyUnit: recurrence.frequencyUnit, intervalCount: recurrence.intervalCount, weekDays: recurrence.weekDays ?? [], endDate: recurrence.endDate ?? '' });
      }
      return;
    }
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
      const initialGoalId = this.initialGoalId();
      if (initialGoalId && this.goals().some((goal) => goal.id === initialGoalId)) {
        this.savingsContributionForm.controls.goalId.setValue(initialGoalId);
      }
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

    const { goalId, amount, effectiveDate, concept, isRecurring, frequencyUnit, intervalCount, endDate, weekDays } =
      this.savingsContributionForm.getRawValue();

    if (amount === null || !Number.isFinite(amount) || amount <= 0) {
      this.savingsContributionForm.controls.amount.setErrors({ invalidAmount: true });
      this.savingsContributionForm.controls.amount.markAsTouched();
      return;
    }

    if (!this.contributionToEdit() && !this.goals().some((goal) => goal.id === goalId)) {
      this.saveErrorMessage.set('Selecciona una meta activa disponible.');
      return;
    }

    if ((!this.contributionToEdit() && isRecurring) || this.recurrenceToEdit()) {
      const limits: Record<RecurrenceFrequencyUnit, number> = { daily: 365, weekly: 52, semi_monthly: 1, monthly: 120, yearly: 10 };
      const interval = frequencyUnit === 'semi_monthly' ? 1 : intervalCount;
      if (interval === null || !Number.isInteger(interval) || interval < 1 || interval > limits[frequencyUnit]) {
        this.saveErrorMessage.set('Ingresa un intervalo válido para la frecuencia seleccionada.');
        return;
      }
      if (frequencyUnit === 'weekly' && weekDays.length === 0) {
        this.saveErrorMessage.set('Selecciona al menos un día de la semana.');
        return;
      }
      if (endDate && endDate < effectiveDate) {
        this.saveErrorMessage.set('La fecha de finalización no puede ser anterior a la fecha de inicio.');
        return;
      }
    }

    const savingsContributionData: SavingsContributionInput = {
      goalId,
      amount,
      effectiveDate,
      concept: concept.trim() || null,
    };

    this.isSaving.set(true);
    try {
      const editing = this.contributionToEdit();
      if (editing && this.recurrenceToEdit()) {
        if (!editing.recurrenceOccurrenceId) throw new Error('A recurrence occurrence identifier is required.');
        await this.recurrenceService.updateRecurringTransaction(editing.recurrenceOccurrenceId, {
          amount, concept: savingsContributionData.concept, startDate: effectiveDate,
          frequencyUnit, intervalCount: frequencyUnit === 'semi_monthly' ? 1 : intervalCount!,
          endDate: endDate || null, weekDays: frequencyUnit === 'weekly' ? weekDays : null,
        });
        this.recurrenceSaved.emit();
        return;
      }
      if (!editing && isRecurring) {
        await this.recurrenceService.createRecurringTransaction({
          goalId, amount, concept: savingsContributionData.concept, startDate: effectiveDate,
          frequencyUnit, intervalCount: frequencyUnit === 'semi_monthly' ? 1 : intervalCount!,
          endDate: endDate || null, weekDays: frequencyUnit === 'weekly' ? weekDays : null,
        });
        this.savingsContributionForm.reset({ goalId: '', amount: null, effectiveDate: this.currentLocalDate(), concept: '', isRecurring: false, frequencyUnit: 'monthly', intervalCount: 1, endDate: '', weekDays: [] });
        this.showSuccessMessage('El aporte recurrente se registró correctamente.');
        this.recurrenceSaved.emit();
        return;
      }
      const saved = editing
        ? await this.financialSavingsService.updateSavingsContribution(editing.id, { amount, effectiveDate, concept: savingsContributionData.concept })
        : await this.financialSavingsService.createSavingsContribution(savingsContributionData);
      this.savingsContributionForm.reset({ goalId: '', amount: null, effectiveDate: this.currentLocalDate(), concept: '', isRecurring: false, frequencyUnit: 'monthly', intervalCount: 1, endDate: '', weekDays: [] });
      if (!editing) this.showSuccessMessage('El aporte se registró correctamente.');
      this.contributionSaved.emit(saved);
    } catch {
      this.saveErrorMessage.set('No fue posible guardar el aporte. Inténtalo nuevamente.');
    } finally {
      this.isSaving.set(false);
    }
  }

  public toggleWeekday(day: number): void {
    const control = this.savingsContributionForm.controls.weekDays;
    control.setValue(control.value.includes(day) ? control.value.filter((value) => value !== day) : [...control.value, day].sort((a, b) => a - b));
  }

  private showSuccessMessage(message: string): void {
    if (this.successMessageTimeout !== null) clearTimeout(this.successMessageTimeout);
    this.successMessage.set(message);
    this.successMessageTimeout = setTimeout(() => {
      this.successMessage.set(null);
      this.successMessageTimeout = null;
    }, 2000);
  }

  private currentLocalDate(): string {
    const today = new Date();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${today.getFullYear()}-${month}-${day}`;
  }
}
