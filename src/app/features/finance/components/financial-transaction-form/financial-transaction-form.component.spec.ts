import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FinancialCategory } from '../../models/categories/financial-category.model';
import { FinancialTransaction } from '../../models/transactions/financial-transaction.model';
import { FinancialService } from '../../services/financial.service';
import { FinancialCategoryService } from '../../services/financial-category.service';
import { FinancialRecurrenceService } from '../../services/financial-recurrence.service';
import { FinancialTransactionFormComponent } from './financial-transaction-form.component';

describe('FinancialTransactionFormComponent', () => {
  const getCategories = vi.fn();
  const getSubcategories = vi.fn();
  const createTransaction = vi.fn();
  const createRecurringTransaction = vi.fn();
  const updateTransaction = vi.fn();
  const updateRecurringTransaction = vi.fn();

  const financialServiceMock = {
    createTransaction,
    updateTransaction,
  };

  const expenseCategories: FinancialCategory[] = [
    {
      id: 'expense-category-1',
      name: 'Alimentación',
      transactionType: 'expense',
      isActive: true,
      sortOrder: 1,
    },
  ];

  let component: FinancialTransactionFormComponent;
  let fixture: ComponentFixture<FinancialTransactionFormComponent>;

  beforeEach(async () => {
    vi.clearAllMocks();
    getCategories.mockResolvedValue(expenseCategories);
    getSubcategories.mockResolvedValue([]);

    await TestBed.configureTestingModule({
      imports: [FinancialTransactionFormComponent],
      providers: [
        {
          provide: FinancialCategoryService,
          useValue: { getCategories, getSubcategories },
        },
        {
          provide: FinancialRecurrenceService,
          useValue: { createRecurringTransaction, updateRecurringTransaction },
        },
        {
          provide: FinancialService,
          useValue: financialServiceMock,
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FinancialTransactionFormComponent);
    component = fixture.componentInstance;
  });

  async function initializeComponent(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('should load the initial expense categories', async () => {
    await initializeComponent();

    expect(getCategories).toHaveBeenCalledWith('expense');
    expect(component.categories()).toEqual(expenseCategories);
    expect(component.isLoadingCategories()).toBe(false);
    expect(component.loadErrorMessage()).toBeNull();
  });

  it('should mark required fields as touched without submitting an invalid transaction', async () => {
    await initializeComponent();

    await component.onSave();

    expect(component.transactionForm.controls.amount.touched).toBe(true);
    expect(component.transactionForm.controls.categoryId.touched).toBe(true);
    expect(createTransaction).not.toHaveBeenCalled();
  });

  it('should save an expense with normalized optional fields and reset only entry fields', async () => {
    await initializeComponent();
    createTransaction.mockResolvedValue({ id: 'transaction-1' });
    const expectedNextEffectiveDate = component.transactionForm.controls.effectiveDate.value;
    vi.useFakeTimers();

    try {
      component.transactionForm.patchValue({
        transactionType: 'expense',
        categoryId: 'expense-category-1',
        subcategoryId: null,
        amount: 25000,
        effectiveDate: '2026-10-31',
        concept: '  Mercado semanal  ',
        expenseScope: 'shared',
        isSmallExpense: true,
      });

      await component.onSave();

      expect(createTransaction).toHaveBeenCalledWith({
        transactionType: 'expense',
        categoryId: 'expense-category-1',
        subcategoryId: null,
        amount: 25000,
        effectiveDate: '2026-10-31',
        concept: 'Mercado semanal',
        expenseScope: 'shared',
        isSmallExpense: true,
      });
      expect(component.successMessage()).toBe('El movimiento se registró correctamente.');
      expect(component.transactionForm.controls.transactionType.value).toBe('expense');
      expect(component.transactionForm.controls.effectiveDate.value).toBe(
        expectedNextEffectiveDate,
      );
      expect(component.transactionForm.controls.categoryId.value).toBe('');
      expect(component.transactionForm.controls.amount.value).toBeNull();
      expect(component.transactionForm.controls.concept.value).toBe('');
      expect(component.transactionForm.controls.isSmallExpense.value).toBe(false);
      expect(component.isSaving()).toBe(false);

      vi.advanceTimersByTime(2000);

      expect(component.successMessage()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('should omit expense-only values when saving an income', async () => {
    await initializeComponent();
    createTransaction.mockResolvedValue({ id: 'transaction-1' });

    component.transactionForm.patchValue({
      transactionType: 'income',
      categoryId: 'income-category-1',
      subcategoryId: 'income-subcategory-1',
      amount: 4000000,
      effectiveDate: '2026-11-02',
      concept: '',
      expenseScope: 'shared',
      isSmallExpense: true,
    });

    await component.onSave();

    expect(createTransaction).toHaveBeenCalledWith({
      transactionType: 'income',
      categoryId: 'income-category-1',
      subcategoryId: 'income-subcategory-1',
      amount: 4000000,
      effectiveDate: '2026-11-02',
      concept: null,
      expenseScope: null,
      isSmallExpense: false,
    });
  });

  it('should create a monthly recurrence without emitting a transaction', async () => {
    await initializeComponent();
    createRecurringTransaction.mockResolvedValue('schedule-1');
    const emittedTransactions: FinancialTransaction[] = [];
    component.transactionSaved.subscribe((transaction) => emittedTransactions.push(transaction));
    vi.useFakeTimers();

    try {
      component.transactionForm.patchValue({
        transactionType: 'expense',
        categoryId: 'expense-category-1',
        amount: 200000,
        effectiveDate: '2027-01-31',
        concept: '  Arriendo  ',
        expenseScope: 'shared',
        isRecurring: true,
        frequencyUnit: 'monthly',
        intervalCount: 2,
        endDate: '2027-05-31',
      });

      await component.onSave();

      expect(createRecurringTransaction).toHaveBeenCalledWith({
        transactionType: 'expense',
        categoryId: 'expense-category-1',
        subcategoryId: null,
        amount: 200000,
        concept: 'Arriendo',
        expenseScope: 'shared',
        isSmallExpense: false,
        frequencyUnit: 'monthly',
        intervalCount: 2,
        startDate: '2027-01-31',
        endDate: '2027-05-31',
        weekDays: null,
        dayOfMonth: 31,
      });
      expect(createTransaction).not.toHaveBeenCalled();
      expect(emittedTransactions).toEqual([]);
      expect(component.successMessage()).toBe('La recurrencia se creó correctamente.');
      expect(component.transactionForm.controls.isRecurring.value).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should require a selected weekday before creating a weekly recurrence', async () => {
    await initializeComponent();
    component.transactionForm.patchValue({
      categoryId: 'expense-category-1',
      amount: 25000,
      isRecurring: true,
      frequencyUnit: 'weekly',
      weekDays: [],
    });

    await component.onSave();

    expect(createRecurringTransaction).not.toHaveBeenCalled();
    expect(createTransaction).not.toHaveBeenCalled();
    expect(component.saveErrorMessage()).toBe('Selecciona al menos un día de la semana.');
  });

  it('should save selected weekdays in order for an indefinite weekly recurrence', async () => {
    await initializeComponent();
    createRecurringTransaction.mockResolvedValue('schedule-1');

    component.transactionForm.patchValue({
      categoryId: 'expense-category-1',
      amount: 25000,
      effectiveDate: '2028-01-03',
      isRecurring: true,
      frequencyUnit: 'weekly',
      intervalCount: 2,
    });
    component.toggleWeekDay(5);
    component.toggleWeekDay(1);
    component.toggleWeekDay(5);
    component.toggleWeekDay(5);

    expect(component.transactionForm.controls.weekDays.value).toEqual([1, 5]);
    expect(component.getRecurrenceSummary()).toContain('semana de por medio, los lunes y viernes');

    await component.onSave();

    expect(createRecurringTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        frequencyUnit: 'weekly',
        intervalCount: 2,
        startDate: '2028-01-03',
        endDate: null,
        weekDays: [1, 5],
        dayOfMonth: null,
      }),
    );
  });

  it('should explain the short-month rule before saving a monthly recurrence', async () => {
    await initializeComponent();
    component.transactionForm.patchValue({
      effectiveDate: '2027-01-31',
      isRecurring: true,
      frequencyUnit: 'monthly',
      intervalCount: 1,
    });

    expect(component.getRecurrenceSummary()).toContain('todos los meses, el día 31');
    expect(component.getRecurrenceSummary()).toContain(
      'En meses más cortos se usará su último día',
    );
  });

  it('should clear schedule fields when recurrence is turned off', async () => {
    await initializeComponent();
    component.transactionForm.patchValue({
      isRecurring: true,
      frequencyUnit: 'weekly',
      intervalCount: 3,
      weekDays: [1, 5],
      endDate: '2028-12-31',
    });

    component.transactionForm.controls.isRecurring.setValue(false);

    expect(component.transactionForm.controls.frequencyUnit.value).toBe('monthly');
    expect(component.transactionForm.controls.intervalCount.value).toBe(1);
    expect(component.transactionForm.controls.weekDays.value).toEqual([]);
    expect(component.transactionForm.controls.endDate.value).toBeNull();
  });

  it.each([
    { frequencyUnit: 'daily', intervalCount: 3 },
    { frequencyUnit: 'semi_monthly', intervalCount: 1 },
    { frequencyUnit: 'yearly', intervalCount: 2 },
  ] as const)(
    'should save a $frequencyUnit recurrence without unused schedule fields',
    async ({ frequencyUnit, intervalCount }) => {
      await initializeComponent();
      createRecurringTransaction.mockResolvedValue('schedule-1');

      component.transactionForm.patchValue({
        transactionType: 'income',
        categoryId: 'income-category-1',
        amount: 4000000,
        effectiveDate: '2028-02-29',
        expenseScope: 'shared',
        isSmallExpense: true,
        isRecurring: true,
        frequencyUnit,
        intervalCount,
      });

      await component.onSave();

      expect(createRecurringTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          transactionType: 'income',
          expenseScope: null,
          isSmallExpense: false,
          frequencyUnit,
          intervalCount,
          startDate: '2028-02-29',
          endDate: null,
          weekDays: null,
          dayOfMonth: null,
        }),
      );
      expect(createTransaction).not.toHaveBeenCalled();
    },
  );

  it.each([
    { frequencyUnit: 'daily', intervalCount: 366 },
    { frequencyUnit: 'weekly', intervalCount: 53 },
    { frequencyUnit: 'monthly', intervalCount: 121 },
    { frequencyUnit: 'yearly', intervalCount: 11 },
    { frequencyUnit: 'semi_monthly', intervalCount: 2 },
    { frequencyUnit: 'daily', intervalCount: 1.5 },
  ] as const)(
    'should reject an invalid $frequencyUnit interval of $intervalCount',
    async ({ frequencyUnit, intervalCount }) => {
      await initializeComponent();
      component.transactionForm.patchValue({
        categoryId: 'expense-category-1',
        amount: 25000,
        isRecurring: true,
        frequencyUnit,
        intervalCount,
      });

      await component.onSave();

      expect(createRecurringTransaction).not.toHaveBeenCalled();
      expect(component.saveErrorMessage()).toBe(
        'Ingresa un intervalo válido para la frecuencia elegida.',
      );
      expect(component.transactionForm.controls.intervalCount.touched).toBe(true);
    },
  );

  it('should reject a recurrence ending before its start date', async () => {
    await initializeComponent();
    component.transactionForm.patchValue({
      categoryId: 'expense-category-1',
      amount: 25000,
      effectiveDate: '2028-03-01',
      isRecurring: true,
      endDate: '2028-02-29',
    });

    await component.onSave();

    expect(createRecurringTransaction).not.toHaveBeenCalled();
    expect(component.saveErrorMessage()).toBe(
      'La fecha de finalización no puede ser anterior a la fecha de inicio.',
    );
    expect(component.transactionForm.controls.endDate.touched).toBe(true);
  });

  it('should preserve the entered recurrence and show an error when creation fails', async () => {
    await initializeComponent();
    createRecurringTransaction.mockRejectedValue(new Error('Database request failed'));
    component.transactionForm.patchValue({
      categoryId: 'expense-category-1',
      amount: 25000,
      isRecurring: true,
    });

    await component.onSave();

    expect(component.saveErrorMessage()).toBe(
      'No fue posible crear la recurrencia. Inténtalo nuevamente.',
    );
    expect(component.transactionForm.controls.isRecurring.value).toBe(true);
    expect(component.transactionForm.controls.amount.value).toBe(25000);
    expect(component.successMessage()).toBeNull();
    expect(component.isSaving()).toBe(false);
  });

  it('should not submit the same recurrence twice while the first request is pending', async () => {
    await initializeComponent();
    let finishRequest!: (scheduleId: string) => void;
    createRecurringTransaction.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          finishRequest = resolve;
        }),
    );
    component.transactionForm.patchValue({
      categoryId: 'expense-category-1',
      amount: 25000,
      isRecurring: true,
    });

    const firstSave = component.onSave();
    await component.onSave();

    expect(createRecurringTransaction).toHaveBeenCalledTimes(1);
    expect(component.isSaving()).toBe(true);

    finishRequest('schedule-1');
    await firstSave;

    expect(component.isSaving()).toBe(false);
  });

  it('should populate and update the recurring series from the selected occurrence', async () => {
    const transaction: FinancialTransaction = {
      id: 'transaction-1',
      coupleSpaceId: 'space-1',
      createdBy: 'user-1',
      transactionType: 'expense',
      categoryId: 'expense-category-1',
      subcategoryId: null,
      amount: '900.0000',
      currencyCode: 'COP',
      effectiveDate: '2028-03-15',
      concept: null,
      expenseScope: 'personal',
      isSmallExpense: false,
      createdAt: '2028-01-01T00:00:00Z',
      updatedAt: '2028-01-01T00:00:00Z',
    };
    fixture.componentRef.setInput('transactionToEdit', transaction);
    fixture.componentRef.setInput('recurrenceOccurrenceIdToEdit', 'occurrence-1');
    fixture.componentRef.setInput('recurrenceScheduleToEdit', {
      id: 'schedule-1',
      frequencyUnit: 'monthly',
      intervalCount: 2,
      weekDays: null,
      dayOfMonth: 15,
      monthOfYear: null,
      startDate: '2028-01-15',
      endDate: null,
      isActive: true,
      template: { amount: '1000.0000' },
    });
    updateRecurringTransaction.mockResolvedValue('new-schedule');
    const saved = vi.fn();
    component.recurrenceSaved.subscribe(saved);
    await initializeComponent();

    expect(component.transactionForm.controls.amount.value).toBe(1000);
    expect(component.transactionForm.controls.intervalCount.value).toBe(2);
    expect(component.transactionForm.controls.isRecurring.disabled).toBe(true);
    await component.onSave();
    expect(updateRecurringTransaction).toHaveBeenCalledWith(
      'occurrence-1',
      expect.objectContaining({
        amount: 1000,
        frequencyUnit: 'monthly',
        intervalCount: 2,
        startDate: '2028-03-15',
        dayOfMonth: 15,
      }),
    );
    expect(updateTransaction).not.toHaveBeenCalled();
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('should populate and save the supplied transaction in editing mode', async () => {
    const transactionToEdit: FinancialTransaction = {
      id: 'transaction-1',
      coupleSpaceId: 'couple-space-1',
      createdBy: 'user-1',
      transactionType: 'expense',
      categoryId: 'expense-category-1',
      subcategoryId: null,
      amount: '25000.0000',
      currencyCode: 'COP',
      effectiveDate: '2026-11-01',
      concept: 'Mercado semanal',
      expenseScope: 'shared',
      isSmallExpense: true,
      createdAt: '2026-11-01T12:00:00.000Z',
      updatedAt: '2026-11-01T12:00:00.000Z',
    };
    const savedTransaction = { ...transactionToEdit, amount: '30000.0000' };
    const emittedTransactions: FinancialTransaction[] = [];

    fixture.componentRef.setInput('transactionToEdit', transactionToEdit);
    updateTransaction.mockResolvedValue(savedTransaction);
    component.transactionSaved.subscribe((transaction) => emittedTransactions.push(transaction));

    await initializeComponent();

    expect(component.isEditing()).toBe(true);
    expect(component.transactionForm.getRawValue()).toEqual({
      transactionType: 'expense',
      categoryId: 'expense-category-1',
      subcategoryId: null,
      amount: 25000,
      effectiveDate: '2026-11-01',
      concept: 'Mercado semanal',
      expenseScope: 'shared',
      isSmallExpense: true,
      isRecurring: false,
      frequencyUnit: 'monthly',
      intervalCount: 1,
      endDate: null,
      weekDays: [],
    });

    component.transactionForm.controls.amount.setValue(30000);
    await component.onSave();

    expect(updateTransaction).toHaveBeenCalledWith('transaction-1', {
      transactionType: 'expense',
      categoryId: 'expense-category-1',
      subcategoryId: null,
      amount: 30000,
      effectiveDate: '2026-11-01',
      concept: 'Mercado semanal',
      expenseScope: 'shared',
      isSmallExpense: true,
    });
    expect(createTransaction).not.toHaveBeenCalled();
    expect(component.successMessage()).toBeNull();
    expect(emittedTransactions).toEqual([savedTransaction]);
  });

  it('should show a save error when the transaction cannot be created', async () => {
    await initializeComponent();
    createTransaction.mockRejectedValue(new Error('Database request failed'));

    component.transactionForm.patchValue({
      transactionType: 'expense',
      categoryId: 'expense-category-1',
      subcategoryId: null,
      amount: 25000,
      effectiveDate: '2026-10-31',
      concept: '',
      expenseScope: 'personal',
      isSmallExpense: false,
    });

    await component.onSave();

    expect(component.saveErrorMessage()).toBe(
      'No fue posible guardar el movimiento. Inténtalo nuevamente.',
    );
    expect(component.successMessage()).toBeNull();
    expect(component.isSaving()).toBe(false);
  });
});
