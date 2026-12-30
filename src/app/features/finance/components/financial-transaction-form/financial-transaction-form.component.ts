import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FinancialService } from '../../services/financial.service';
import { FinancialCategoryService } from '../../services/financial-category.service';
import { FinancialRecurrenceService } from '../../services/financial-recurrence.service';
import { FinancialCategory } from '../../models/categories/financial-category.model';
import { FinancialSubcategory } from '../../models/categories/financial-subcategory.model';
import {
  TransactionType,
  ExpenseScope,
  FinancialTransaction,
} from '../../models/transactions/financial-transaction.model';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FinancialTransactionInput } from '../../models/transactions/financial-transaction.input';
import { CurrencyAmountInputComponent } from '../currency-amount-input/currency-amount-input.component';
import {
  RecurrenceFrequencyUnit,
  RecurringTransactionInput,
} from '../../models/recurrence/recurring-transaction.input';
import { RecurrenceSchedule } from '../../models/recurrence/recurrence-schedule.model';

@Component({
  selector: 'app-financial-transaction-form',
  imports: [ReactiveFormsModule, CurrencyAmountInputComponent],
  templateUrl: './financial-transaction-form.html',
})
export class FinancialTransactionFormComponent implements OnInit {
  private readonly financialService = inject(FinancialService);
  private readonly financialCategoryService = inject(FinancialCategoryService);
  private readonly financialRecurrenceService = inject(FinancialRecurrenceService);
  private readonly destroyRef = inject(DestroyRef);

  public readonly categories = signal<FinancialCategory[]>([]);
  public readonly subcategories = signal<FinancialSubcategory[]>([]);

  public readonly isLoadingCategories = signal(true);
  public readonly isLoadingSubcategories = signal(false);
  public readonly isSaving = signal(false);

  public readonly loadErrorMessage = signal<string | null>(null);
  public readonly subcategoryErrorMessage = signal<string | null>(null);
  public readonly saveErrorMessage = signal<string | null>(null);
  public readonly successMessage = signal<string | null>(null);
  public readonly transactionToEdit = input<FinancialTransaction | null>(null);
  public readonly registrationType = input<TransactionType | null>(null);
  public readonly recurrenceScheduleToEdit = input<RecurrenceSchedule | null>(null);
  public readonly recurrenceOccurrenceIdToEdit = input<string | null>(null);
  public readonly isEditing = computed(() => this.transactionToEdit() !== null);
  public readonly isEditingRecurrence = computed(() => this.recurrenceScheduleToEdit() !== null);
  readonly transactionSaved = output<FinancialTransaction>();
  readonly recurrenceSaved = output<void>();

  public readonly weekDayOptions = [
    { value: 1, label: 'L', name: 'Lunes' },
    { value: 2, label: 'M', name: 'Martes' },
    { value: 3, label: 'M', name: 'Miércoles' },
    { value: 4, label: 'J', name: 'Jueves' },
    { value: 5, label: 'V', name: 'Viernes' },
    { value: 6, label: 'S', name: 'Sábado' },
    { value: 7, label: 'D', name: 'Domingo' },
  ] as const;

  readonly transactionForm = new FormGroup({
    transactionType: new FormControl<TransactionType>('expense', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    categoryId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    subcategoryId: new FormControl<string | null>(null),
    amount: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(1)],
    }),
    effectiveDate: new FormControl(this.getCurrentLocalDate(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    concept: new FormControl<string>('', {
      nonNullable: true,
    }),
    expenseScope: new FormControl<ExpenseScope>('personal', {
      nonNullable: true,
    }),
    isSmallExpense: new FormControl<boolean>(false, {
      nonNullable: true,
    }),
    isRecurring: new FormControl<boolean>(false, {
      nonNullable: true,
    }),
    frequencyUnit: new FormControl<RecurrenceFrequencyUnit>('monthly', {
      nonNullable: true,
    }),
    intervalCount: new FormControl<number>(1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1)],
    }),
    endDate: new FormControl<string | null>(null),
    weekDays: new FormControl<number[]>([], {
      nonNullable: true,
    }),
  });

  constructor() {
    effect(() => {
      const type = this.registrationType();
      if (type && !this.isEditing() && this.transactionForm.controls.transactionType.value !== type) {
        this.transactionForm.controls.transactionType.setValue(type);
      }
    });
  }

  public ngOnInit(): void {
    this.transactionForm.controls.isRecurring.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((isRecurring) => {
        if (!isRecurring) {
          this.transactionForm.controls.frequencyUnit.setValue('monthly');
          this.transactionForm.controls.intervalCount.setValue(1);
          this.transactionForm.controls.weekDays.setValue([]);
          this.transactionForm.controls.endDate.setValue(null);
        }
      });

    this.transactionForm.controls.frequencyUnit.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.transactionForm.controls.intervalCount.setValue(1);
      });

    this.transactionForm.controls.transactionType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((transactionType) => {
        this.transactionForm.controls.categoryId.reset();
        this.categories.set([]);
        this.transactionForm.controls.expenseScope.reset();
        this.transactionForm.controls.isSmallExpense.reset();
        void this.loadCategories(transactionType);
      });

    this.transactionForm.controls.categoryId.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((categoryId) => {
        this.transactionForm.controls.subcategoryId.reset();
        if (!categoryId) {
          this.subcategories.set([]);
          this.subcategoryErrorMessage.set(null);
          return;
        }
        void this.loadSubcategories(categoryId);
      });

    const transactionToEdit = this.transactionToEdit();

    if (transactionToEdit) {
      void this.populateFormForEditing();
      return;
    }
    if (this.registrationType()) {
      this.transactionForm.controls.transactionType.setValue(this.registrationType()!, { emitEvent: false });
    }
    void this.loadCategories(this.transactionForm.controls.transactionType.value);
  }

  private async loadCategories(transactionType: TransactionType): Promise<void> {
    this.isLoadingCategories.set(true);

    this.loadErrorMessage.set(null);
    try {
      const categories: FinancialCategory[] =
        await this.financialCategoryService.getCategories(transactionType);
      this.categories.set(categories);
    } catch {
      this.loadErrorMessage.set(
        'No fue posible cargar las categorías. Recarga la página e inténtalo nuevamente.',
      );
      this.categories.set([]);
    } finally {
      this.isLoadingCategories.set(false);
    }
  }

  public async onSave(): Promise<void> {
    if (this.isSaving()) {
      return;
    }

    this.saveErrorMessage.set(null);

    if (this.transactionForm.invalid) {
      this.transactionForm.markAllAsTouched();
      return;
    }
    this.successMessage.set(null);

    const {
      transactionType,
      categoryId,
      subcategoryId,
      amount,
      effectiveDate,
      concept,
      expenseScope,
      isSmallExpense,
      isRecurring,
      frequencyUnit,
      intervalCount,
      endDate,
      weekDays,
    } = this.transactionForm.getRawValue();

    if (amount === null) {
      return;
    }

    const transactionToEdit = this.transactionToEdit();
    const createRecurrence = !transactionToEdit && isRecurring;
    const editRecurrence = this.isEditingRecurrence();

    if (createRecurrence || editRecurrence) {
      const maxIntervalByFrequency: Record<RecurrenceFrequencyUnit, number> = {
        daily: 365,
        weekly: 52,
        semi_monthly: 1,
        monthly: 120,
        yearly: 10,
      };

      if (
        !Number.isInteger(intervalCount) ||
        intervalCount < 1 ||
        intervalCount > maxIntervalByFrequency[frequencyUnit]
      ) {
        this.saveErrorMessage.set('Ingresa un intervalo válido para la frecuencia elegida.');
        this.transactionForm.controls.intervalCount.markAsTouched();
        return;
      }

      if (frequencyUnit === 'weekly' && weekDays.length === 0) {
        this.saveErrorMessage.set('Selecciona al menos un día de la semana.');
        this.transactionForm.controls.weekDays.markAsTouched();
        return;
      }

      if (endDate && endDate < effectiveDate) {
        this.saveErrorMessage.set(
          'La fecha de finalización no puede ser anterior a la fecha de inicio.',
        );
        this.transactionForm.controls.endDate.markAsTouched();
        return;
      }
    }

    const sharedInput: Omit<FinancialTransactionInput, 'effectiveDate'> = {
      transactionType,
      categoryId,
      subcategoryId,
      amount,
      concept: concept.trim() || null,
      expenseScope: transactionType === 'expense' ? expenseScope : null,
      isSmallExpense: transactionType === 'expense' ? isSmallExpense : false,
    };

    const input: FinancialTransactionInput = {
      ...sharedInput,
      effectiveDate,
    };

    this.isSaving.set(true);

    try {
      if (editRecurrence) {
        const occurrenceId = this.recurrenceOccurrenceIdToEdit();

        if (!occurrenceId) {
          throw new Error('A recurrence occurrence identifier is required.');
        }

        const recurringInput: RecurringTransactionInput = {
          ...sharedInput,
          frequencyUnit,
          intervalCount: frequencyUnit === 'semi_monthly' ? 1 : intervalCount,
          startDate: effectiveDate,
          endDate: endDate || null,
          weekDays: frequencyUnit === 'weekly' ? weekDays : null,
          dayOfMonth: frequencyUnit === 'monthly' ? Number(effectiveDate.slice(8, 10)) : null,
        };

        await this.financialRecurrenceService.updateRecurringTransaction(
          occurrenceId,
          recurringInput,
        );
        this.recurrenceSaved.emit();
      } else if (transactionToEdit) {
        const savedTransaction = await this.financialService.updateTransaction(
          transactionToEdit.id,
          input,
        );
        this.transactionSaved.emit(savedTransaction);
      } else if (createRecurrence) {
        const recurringInput: RecurringTransactionInput = {
          ...sharedInput,
          frequencyUnit,
          intervalCount: frequencyUnit === 'semi_monthly' ? 1 : intervalCount,
          startDate: effectiveDate,
          endDate: endDate || null,
          weekDays: frequencyUnit === 'weekly' ? weekDays : null,
          dayOfMonth: frequencyUnit === 'monthly' ? Number(effectiveDate.slice(8, 10)) : null,
        };

        await this.financialRecurrenceService.createRecurringTransaction(recurringInput);
        this.showSuccessMessage('La recurrencia se creó correctamente.');
        this.resetFieldsForNextTransaction();
      } else {
        const savedTransaction = await this.financialService.createTransaction(input);
        this.showSuccessMessage('El movimiento se registró correctamente.');
        this.resetFieldsForNextTransaction();
        this.transactionSaved.emit(savedTransaction);
      }
    } catch {
      this.saveErrorMessage.set(
        createRecurrence
          ? 'No fue posible crear la recurrencia. Inténtalo nuevamente.'
          : 'No fue posible guardar el movimiento. Inténtalo nuevamente.',
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  private resetFieldsForNextTransaction(): void {
    this.transactionForm.controls.isRecurring.reset();
    this.transactionForm.controls.categoryId.reset();
    this.transactionForm.controls.amount.reset();
    this.transactionForm.controls.concept.reset();
    this.transactionForm.controls.isSmallExpense.reset();
    this.transactionForm.controls.effectiveDate.reset();
  }

  private async loadSubcategories(categoryId: string): Promise<void> {
    this.isLoadingSubcategories.set(true);

    this.subcategoryErrorMessage.set(null);
    this.subcategories.set([]);

    try {
      const subcategories: FinancialSubcategory[] =
        await this.financialCategoryService.getSubcategories(categoryId);
      this.subcategories.set(subcategories);
    } catch {
      this.subcategoryErrorMessage.set(
        'No fue posible cargar las subcategorías. Aun así, puedes continuar sin seleccionar una.',
      );
      this.subcategories.set([]);
    } finally {
      this.isLoadingSubcategories.set(false);
    }
  }

  private getCurrentLocalDate(): string {
    const date = new Date();

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }
  private showSuccessMessage(message: string): void {
    this.successMessage.set(message);

    window.setTimeout(() => {
      this.successMessage.set(null);
    }, 2000);
  }

  private async populateFormForEditing(): Promise<void> {
    const transaction = this.transactionToEdit();
    const schedule = this.recurrenceScheduleToEdit();

    if (!transaction) {
      return;
    }

    this.transactionForm.patchValue(
      {
        transactionType: transaction.transactionType,
        categoryId: transaction.categoryId,
        subcategoryId: transaction.subcategoryId,
        amount: Number(transaction.amount),
        effectiveDate: transaction.effectiveDate,
        concept: transaction.concept ?? '',
        expenseScope: transaction.expenseScope ?? 'personal',
        isSmallExpense: transaction.isSmallExpense,
      },
      {
        emitEvent: false,
      },
    );

    if (schedule) {
      this.transactionForm.patchValue(
        {
          isRecurring: true,
          frequencyUnit: schedule.frequencyUnit,
          intervalCount: schedule.intervalCount,
          weekDays: schedule.weekDays ?? [],
          endDate: schedule.endDate,
          amount: Number(schedule.template.amount),
        },
        { emitEvent: false },
      );
      this.transactionForm.controls.isRecurring.disable({ emitEvent: false });
    }

    await Promise.all([
      this.loadCategories(transaction.transactionType),
      this.loadSubcategories(transaction.categoryId),
    ]);
  }

  public toggleWeekDay(day: number): void {
    const control = this.transactionForm.controls.weekDays;
    const selectedDays = control.value;

    const updatedDays = selectedDays.includes(day)
      ? selectedDays.filter((selectedDay) => selectedDay !== day)
      : [...selectedDays, day].sort((a, b) => a - b);

    control.setValue(updatedDays);
  }

  public getRecurrenceSummary(): string | null {
    const { effectiveDate, endDate, frequencyUnit, intervalCount, weekDays } =
      this.transactionForm.getRawValue();

    if (!effectiveDate || !Number.isInteger(intervalCount) || intervalCount < 1) {
      return null;
    }

    const startDate = new Date(`${effectiveDate}T00:00:00Z`);
    if (Number.isNaN(startDate.getTime())) {
      return null;
    }

    const dayOfMonth = startDate.getUTCDate();
    const dateFormatter = new Intl.DateTimeFormat('es-CO', {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });

    let description: string;

    switch (frequencyUnit) {
      case 'daily':
        description =
          intervalCount === 1
            ? 'Se repetirá todos los días.'
            : intervalCount === 2
              ? 'Se repetirá día de por medio.'
              : `Se repetirá cada ${intervalCount} días.`;
        break;

      case 'weekly': {
        const dayNames = this.weekDayOptions
          .filter((day) => weekDays.includes(day.value))
          .map((day) => day.name.toLowerCase());

        if (dayNames.length === 0) {
          return null;
        }

        const lastDay = dayNames[dayNames.length - 1];
        const daysText =
          dayNames.length === 1 ? lastDay : `${dayNames.slice(0, -1).join(', ')} y ${lastDay}`;

        const weekText =
          intervalCount === 1
            ? 'todas las semanas'
            : intervalCount === 2
              ? 'semana de por medio'
              : `cada ${intervalCount} semanas (${intervalCount - 1} semanas de pausa)`;

        description = `Se repetirá ${weekText}, los ${daysText}.`;
        break;
      }

      case 'semi_monthly':
        description = 'Se repetirá el día 15 y el último día de cada mes.';
        break;

      case 'monthly':
        description =
          intervalCount === 1
            ? `Se repetirá todos los meses, el día ${dayOfMonth}.`
            : `Se repetirá cada ${intervalCount} meses, el día ${dayOfMonth}.`;
        if (dayOfMonth > 28) {
          description += ' En meses más cortos se usará su último día.';
        }
        break;

      case 'yearly':
        description =
          intervalCount === 1
            ? `Se repetirá todos los años, el ${dateFormatter.format(startDate)}.`
            : `Se repetirá cada ${intervalCount} años, el ${dateFormatter.format(startDate)}.`;
        break;
    }

    if (!endDate) {
      return `${description} Sin fecha de finalización.`;
    }

    const finalDate = new Date(`${endDate}T00:00:00Z`);
    if (Number.isNaN(finalDate.getTime()) || finalDate < startDate) {
      return null;
    }

    const fullDateFormatter = new Intl.DateTimeFormat('es-CO', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });

    return `${description} Finaliza el ${fullDateFormatter.format(finalDate)}.`;
  }
}
