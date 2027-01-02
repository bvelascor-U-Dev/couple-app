import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { CoupleSpaceOverview } from '../../../couple-space/models/couple-space-overview.model';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import { AuthService } from '../../../auth/services/auth.service';
import type { FinancialActivityItem, FinancialTransactionActivity } from '../../models/activity/financial-activity-item.model';
import type { FinancialActivitySummary } from '../../models/activity/financial-activity-summary.model';
import { FinancialService } from '../../services/financial.service';
import { FinancialCategoryService } from '../../services/financial-category.service';
import { FinancialRecurrenceService } from '../../services/financial-recurrence.service';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { FinancialSavingsRecurrenceService } from '../../services/financial-savings-recurrence.service';
import { FinancialActivityPage } from './financial-activity-page';

registerLocaleData(localeEs, 'es-CO');

describe('FinancialActivityPage', () => {
  const getCurrentCoupleSpace = vi.fn();
  const getFinancialActivity = vi.fn();
  const getFinancialActivitySummary = vi.fn();
  const getCategories = vi.fn();
  const deleteTransaction = vi.fn();
  const getRecurrenceSchedule = vi.fn();
  const stopRecurringTransaction = vi.fn();
  const getSavingsRecurrenceSchedule = vi.fn();
  const stopRecurringSavingsContribution = vi.fn();
  const requireAuthenticatedUserId = vi.fn();

  const coupleSpaceServiceMock = {
    getCurrentCoupleSpace,
  };

  const financialServiceMock = {
    getFinancialActivity,
    getFinancialActivitySummary,
    deleteTransaction,
  };

  const authServiceMock = {
    requireAuthenticatedUserId,
  };

  const overview: CoupleSpaceOverview = {
    coupleSpace: {
      id: 'couple-space-1',
      name: 'Ana y Brayan',
      currencyCode: 'COP',
      createdBy: 'user-1',
      createdAt: '2026-11-01T12:00:00.000Z',
      updatedAt: '2026-11-01T12:00:00.000Z',
    },
    membership: {
      coupleSpaceId: 'couple-space-1',
      userId: 'user-1',
      role: 'owner',
      joinedAt: '2026-11-01T12:00:00.000Z',
    },
    members: [
      {
        userId: 'user-1',
        displayName: 'Brayan Román',
        role: 'owner',
        joinedAt: '2026-11-01T12:00:00.000Z',
      },
      {
        userId: 'user-2',
        displayName: 'Ana María',
        role: 'member',
        joinedAt: '2026-11-01T12:00:00.000Z',
      },
    ],
  };

  const activityItems: FinancialTransactionActivity[] = [
    {
      entryType: 'transaction',
      id: 'transaction-1',
      coupleSpaceId: 'couple-space-1',
      createdBy: 'user-2',
      transactionType: 'expense',
      categoryId: 'category-1',
      subcategoryId: 'subcategory-1',
      amount: '25000.0000',
      currencyCode: 'COP',
      effectiveDate: '2026-11-04',
      concept: 'Mercado semanal',
      expenseScope: 'shared',
      isSmallExpense: false,
      createdAt: '2026-11-04T12:00:00.000Z',
      updatedAt: '2026-11-04T12:00:00.000Z',
      categoryName: 'Alimentación',
      subcategoryName: 'Mercado',
      recurrenceOccurrenceId: null,
    },
  ];

  const activitySummary: FinancialActivitySummary = {
    incomeTotal: '4000000.0000',
    expenseTotal: '25000.0000',
    savingsTotal: '0',
    balance: '3975000.0000',
  };

  let component: FinancialActivityPage;
  let fixture: ComponentFixture<FinancialActivityPage>;

  beforeEach(async () => {
    vi.clearAllMocks();
    getCurrentCoupleSpace.mockResolvedValue(overview);
    getFinancialActivity.mockResolvedValue({
      items: activityItems,
      totalCount: activityItems.length,
    });
    getFinancialActivitySummary.mockResolvedValue(activitySummary);
    getCategories.mockResolvedValue([]);
    requireAuthenticatedUserId.mockReturnValue('user-1');

    await TestBed.configureTestingModule({
      imports: [FinancialActivityPage],
      providers: [
        { provide: FinancialSavingsService, useValue: { deleteSavingsContribution: vi.fn() } },
        { provide: FinancialSavingsRecurrenceService, useValue: { getSavingsRecurrenceSchedule, stopRecurringSavingsContribution } },
        {
          provide: CoupleSpaceService,
          useValue: coupleSpaceServiceMock,
        },
        {
          provide: FinancialCategoryService,
          useValue: { getCategories },
        },
        {
          provide: FinancialRecurrenceService,
          useValue: { getRecurrenceSchedule, stopRecurringTransaction },
        },
        {
          provide: FinancialService,
          useValue: financialServiceMock,
        },
        {
          provide: AuthService,
          useValue: authServiceMock,
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FinancialActivityPage);
    component = fixture.componentInstance;
  });

  async function initializeComponent(): Promise<void> {
    fixture.detectChanges();
    await vi.waitFor(() => expect(component.isLoading()).toBe(false));
    fixture.detectChanges();
  }

  it('blocks partner recurrence management and warns when an owned savings recurrence is closed', async () => {
    await initializeComponent();
    const contribution = { entryType: 'savings_contribution' as const, id: 'c', goalId: 'g', goalName: 'Viaje', goalScope: 'shared' as const, coupleSpaceId: 'couple-space-1', createdBy: 'user-2', amount: '100', currencyCode: 'COP', effectiveDate: '2026-11-01', concept: null, recurrenceOccurrenceId: 'o', createdAt: 't', updatedAt: 't' };
    await component.requestSavingsRecurrence(contribution, 'stop');
    expect(getSavingsRecurrenceSchedule).not.toHaveBeenCalled();
    getSavingsRecurrenceSchedule.mockResolvedValue({ isActive: false });
    await component.requestSavingsRecurrence({ ...contribution, createdBy: 'user-1' }, 'edit');
    expect(component.recurrenceClosedMessage()).toContain('detenida');
    expect(component.selectedContributionForEditing()).toBeNull();
  });

  it('should load and render the current couple space activity and summary', async () => {
    await initializeComponent();

    const content = (fixture.nativeElement as HTMLElement).textContent;

    expect(getCurrentCoupleSpace).toHaveBeenCalledTimes(1);
    expect(getFinancialActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        coupleSpaceId: 'couple-space-1',
        creatorId: 'user-1',
        page: 1,
        pageSize: 20,
      }),
    );
    expect(getFinancialActivitySummary).toHaveBeenCalledWith(
      expect.objectContaining({ coupleSpaceId: 'couple-space-1' }),
    );
    expect(component.activityItems()).toEqual(activityItems);
    expect(component.activitySummary()).toEqual(activitySummary);
    expect(content).toContain('Alimentación');
    expect(content).toContain('Ana María');
    expect(content).toContain('Gasto');
    expect(content).toContain('Compartido');
    expect(content).not.toContain('Periódico');
  });

  it('should label an occurrence from a recurring rule', async () => {
    const recurringItem: FinancialActivityItem = {
      ...activityItems[0],
      recurrenceOccurrenceId: 'occurrence-1',
    };
    getFinancialActivity.mockResolvedValue({ items: [recurringItem], totalCount: 1 });

    await initializeComponent();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Periódico');
  });

  it('labels an investment payment funded partly from savings', async () => {
    getFinancialActivity.mockResolvedValue({
      items: [{
        ...activityItems[0],
        investmentId: 'investment-1',
        investmentEntryType: 'loan_payment',
        savingsFundedAmount: '12000',
      }],
      totalCount: 1,
    });

    await initializeComponent();

    const content = (fixture.nativeElement as HTMLElement).textContent;
    expect(content).toContain('Inversión ·');
    expect(content).toContain('Cuota del préstamo');
    expect(content).toContain('Desde ahorros · $12.000');
  });

  it('should reload only the authenticated user activity when selecting the personal view', async () => {
    await initializeComponent();
    getFinancialActivity.mockClear();
    getFinancialActivitySummary.mockClear();

    component.onFiltersChange({
      ...component.selectedFilters(),
      memberView: 'me',
    });

    await vi.waitFor(() => expect(component.isLoading()).toBe(false));

    expect(component.selectedFilters().memberView).toBe('me');
    expect(getFinancialActivity).toHaveBeenCalledWith(
      expect.objectContaining({ creatorId: 'user-1' }),
    );
    expect(getFinancialActivitySummary).toHaveBeenCalledWith(
      expect.objectContaining({ creatorId: 'user-1' }),
    );
  });

  it('should show guidance instead of loading activity when the partner view has no second member', async () => {
    getCurrentCoupleSpace.mockResolvedValue({
      ...overview,
      members: [overview.members[0]],
    });
    await initializeComponent();
    getFinancialActivity.mockClear();
    getFinancialActivitySummary.mockClear();

    component.onFiltersChange({
      ...component.selectedFilters(),
      memberView: 'partner',
    });

    await vi.waitFor(() => expect(component.isLoading()).toBe(false));
    fixture.detectChanges();

    const content = (fixture.nativeElement as HTMLElement).textContent;

    expect(getFinancialActivity).not.toHaveBeenCalled();
    expect(getFinancialActivitySummary).not.toHaveBeenCalled();
    expect(content).toContain('Aún no tienes una pareja vinculada.');
  });

  it('should reset pagination and reload with the complete selected filter set', async () => {
    await initializeComponent();
    component.currentPage.set(2);
    getFinancialActivity.mockClear();
    getFinancialActivitySummary.mockClear();

    component.onFiltersChange({
      ...component.selectedFilters(),
      transactionType: 'expense',
      categoryIds: ['category-1', 'category-2'],
      isSmallExpense: true,
    });

    await vi.waitFor(() => expect(component.isLoading()).toBe(false));

    expect(component.currentPage()).toBe(1);
    expect(getFinancialActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 1,
        transactionType: 'expense',
        categoryIds: ['category-1', 'category-2'],
        isSmallExpense: true,
      }),
    );
    expect(getFinancialActivitySummary).toHaveBeenCalledWith(
      expect.objectContaining({
        transactionType: 'expense',
        categoryIds: ['category-1', 'category-2'],
        isSmallExpense: true,
      }),
    );
  });

  it('should keep the loading state visible until an empty activity request finishes', async () => {
    let resolveActivity: (result: { items: FinancialActivityItem[]; totalCount: number }) => void;
    const pendingActivity = new Promise<{ items: FinancialActivityItem[]; totalCount: number }>(
      (resolve) => {
        resolveActivity = resolve;
      },
    );
    getFinancialActivity.mockReturnValue(pendingActivity);

    fixture.detectChanges();

    let content = (fixture.nativeElement as HTMLElement).textContent;
    expect(content).toContain('Cargando movimientos...');
    expect(content).not.toContain(
      'Aún no hay movimientos en este período o filtros seleccionados.',
    );

    resolveActivity!({ items: [], totalCount: 0 });
    await vi.waitFor(() => expect(component.isLoading()).toBe(false));
    fixture.detectChanges();

    content = (fixture.nativeElement as HTMLElement).textContent;
    expect(content).toContain('Aún no hay movimientos en este período o filtros seleccionados.');
  });

  it('should keep partner-owned transactions read-only', async () => {
    await initializeComponent();

    component.onEditTransaction(activityItems[0]);
    component.onRequestDelete(activityItems[0]);

    expect(component.selectedTransactionForEditing()).toBeNull();
    expect(component.selectedTransactionForDeletion()).toBeNull();
  });

  const schedule = {
    id: 'schedule-1',
    frequencyUnit: 'monthly' as const,
    intervalCount: 1,
    weekDays: null,
    dayOfMonth: 4,
    monthOfYear: null,
    startDate: '2026-11-04',
    endDate: null,
    isActive: true,
    template: { amount: '25000' },
  };

  it('should open recurrence editing only after loading an active owned rule', async () => {
    await initializeComponent();
    const owned = {
      ...activityItems[0],
      createdBy: 'user-1',
      recurrenceOccurrenceId: 'occurrence-1',
    };
    getRecurrenceSchedule.mockResolvedValue(schedule);
    await component.onRequestEditRecurrence(owned);
    expect(getRecurrenceSchedule).toHaveBeenCalledWith('occurrence-1');
    expect(component.recurrenceScheduleForEditing()).toEqual(schedule);
    expect(component.selectedRecurrenceTransactionForEditing()).toEqual(owned);
    component.onCloseEditRecurrence();
    expect(component.recurrenceScheduleForEditing()).toBeNull();
  });

  it.each(['edit', 'stop'] as const)(
    'should show a warning when trying to %s a closed recurrence',
    async (action) => {
      await initializeComponent();
      const owned = {
        ...activityItems[0],
        createdBy: 'user-1',
        recurrenceOccurrenceId: 'occurrence-1',
      };
      getRecurrenceSchedule.mockResolvedValue({ ...schedule, isActive: false });
      if (action === 'edit') await component.onRequestEditRecurrence(owned);
      else await component.onRequestStopRecurrence(owned);
      fixture.detectChanges();
      expect(component.selectedRecurrenceTransactionForEditing()).toBeNull();
      expect(component.selectedRecurrenceTransactionForStopping()).toBeNull();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain(
        'ya fue detenida o reemplazada',
      );
    },
  );

  it('should not load or manage a partner-owned recurrence', async () => {
    await initializeComponent();
    const partner = { ...activityItems[0], recurrenceOccurrenceId: 'occurrence-1' };
    await component.onRequestEditRecurrence(partner);
    await component.onRequestStopRecurrence(partner);
    expect(getRecurrenceSchedule).not.toHaveBeenCalled();
    expect(stopRecurringTransaction).not.toHaveBeenCalled();
  });

  it('should show an error without opening a modal if the rule cannot be loaded', async () => {
    await initializeComponent();
    getRecurrenceSchedule.mockRejectedValue(new Error('Network error'));
    await component.onRequestEditRecurrence({
      ...activityItems[0],
      createdBy: 'user-1',
      recurrenceOccurrenceId: 'occurrence-1',
    });
    expect(component.editRecurrenceErrorMessage()).toContain('No fue posible cargar');
    expect(component.selectedRecurrenceTransactionForEditing()).toBeNull();
    expect(component.isCheckingRecurrence()).toBe(false);
  });

  it('should confirm stopping an active rule, refresh the list and summary, and show success', async () => {
    await initializeComponent();
    const owned = {
      ...activityItems[0],
      createdBy: 'user-1',
      recurrenceOccurrenceId: 'occurrence-1',
    };
    getRecurrenceSchedule.mockResolvedValue(schedule);
    stopRecurringTransaction.mockResolvedValue(3);
    getFinancialActivity.mockClear();
    getFinancialActivitySummary.mockClear();
    await component.onRequestStopRecurrence(owned);
    expect(component.selectedRecurrenceTransactionForStopping()).toEqual(owned);
    await component.onConfirmStopRecurrence();
    expect(stopRecurringTransaction).toHaveBeenCalledWith('occurrence-1');
    expect(component.selectedRecurrenceTransactionForStopping()).toBeNull();
    expect(getFinancialActivity).toHaveBeenCalledTimes(1);
    expect(getFinancialActivitySummary).toHaveBeenCalledTimes(1);
    expect(component.actionSuccessMessage()).toContain('se detuvo correctamente');
  });

  it('should keep the confirmation open and display a stop error', async () => {
    await initializeComponent();
    const owned = {
      ...activityItems[0],
      createdBy: 'user-1',
      recurrenceOccurrenceId: 'occurrence-1',
    };
    getRecurrenceSchedule.mockResolvedValue(schedule);
    stopRecurringTransaction.mockRejectedValue(new Error('Stop failed'));
    await component.onRequestStopRecurrence(owned);
    await component.onConfirmStopRecurrence();
    expect(component.selectedRecurrenceTransactionForStopping()).toEqual(owned);
    expect(component.stopRecurrenceErrorMessage()).toContain('No fue posible detener');
    expect(component.isStoppingRecurrence()).toBe(false);
  });

  it('should delete an owned transaction, refresh activity, and show a success message', async () => {
    const ownedTransaction = { ...activityItems[0], createdBy: 'user-1' };
    deleteTransaction.mockResolvedValue(undefined);
    await initializeComponent();
    getFinancialActivity.mockClear();
    getFinancialActivitySummary.mockClear();

    component.onRequestDelete(ownedTransaction);
    await component.confirmDeleteTransaction();

    expect(deleteTransaction).toHaveBeenCalledWith('transaction-1');
    expect(component.selectedTransactionForDeletion()).toBeNull();
    expect(component.actionSuccessMessage()).toBe('El movimiento se eliminó correctamente.');
    expect(getFinancialActivity).toHaveBeenCalledTimes(1);
    expect(getFinancialActivitySummary).toHaveBeenCalledTimes(1);
  });
});
