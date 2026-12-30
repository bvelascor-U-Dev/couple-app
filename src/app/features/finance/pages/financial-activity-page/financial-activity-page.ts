import {
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FinancialService } from '../../services/financial.service';
import { FinancialCategoryService } from '../../services/financial-category.service';
import { FinancialRecurrenceService } from '../../services/financial-recurrence.service';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import { AuthService } from '../../../auth/services/auth.service';
import { CoupleSpaceOverview } from '../../../couple-space/models/couple-space-overview.model';
import { FinancialActivityItem, FinancialTransactionActivity, SavingsContributionActivity } from '../../models/activity/financial-activity-item.model';
import { FinancialActivityQuery } from '../../models/activity/financial-activity-query.model';
import { CurrencyPipe } from '@angular/common';
import { FinancialActivitySummary } from '../../models/activity/financial-activity-summary.model';
import { FinancialActivityFilters } from '../../models/activity/financial-activity-filters.model';
import { FinancialCategory } from '../../models/categories/financial-category.model';
import { FinancialFilterSelection } from '../../models/activity/financial-filter-selection.model';
import { FinancialFiltersComponent } from '../../components/financial-filters/financial-filters.component';
import { FinancialTransaction } from '../../models/transactions/financial-transaction.model';
import { FinancialTransactionFormComponent } from '../../components/financial-transaction-form/financial-transaction-form.component';
import { RecurrenceSchedule } from '../../models/recurrence/recurrence-schedule.model';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { SavingsContributionForm } from '../../components/savings-contribution-form/savings-contribution-form';
import { FinancialSavingsRecurrenceService } from '../../services/financial-savings-recurrence.service';
import type { SavingsRecurrenceSchedule } from '../../models/savings/savings-recurrence-schedule.model';

@Component({
  selector: 'app-financial-activity-page',
  imports: [CurrencyPipe, FinancialFiltersComponent, FinancialTransactionFormComponent, SavingsContributionForm],
  templateUrl: './financial-activity-page.html',
})
export class FinancialActivityPage implements OnInit {
  private readonly pageSize = 20;
  private readonly hostElement = inject(ElementRef<HTMLElement>);

  private readonly financialService = inject(FinancialService);
  private readonly financialCategoryService = inject(FinancialCategoryService);
  private readonly financialRecurrenceService = inject(FinancialRecurrenceService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);
  private readonly authService = inject(AuthService);
  private readonly financialSavingsService = inject(FinancialSavingsService);
  private readonly savingsRecurrenceService = inject(FinancialSavingsRecurrenceService);
  readonly activityItems = signal<FinancialActivityItem[]>([]);
  readonly activitySummary = signal<FinancialActivitySummary | null>(null);
  readonly coupleSpaceOverview = signal<CoupleSpaceOverview | null>(null);
  readonly selectedFilters = signal<FinancialFilterSelection>(this.createInitialFilters());
  readonly isLoading = signal(true);
  readonly errorMessage = signal<string | null>(null);
  readonly currentUserId = signal<string | null>(null);
  readonly currentPage = signal(1);
  readonly totalCount = signal(0);
  readonly totalPages = computed(() => {
    return Math.max(1, Math.ceil(this.totalCount() / this.pageSize));
  });
  readonly categories = signal<FinancialCategory[]>([]);
  readonly isLoadingCategories = signal(false);
  readonly categoryErrorMessage = signal<string | null>(null);
  readonly selectedTransactionForEditing = signal<FinancialTransaction | null>(null);
  readonly selectedTransactionForDeletion = signal<FinancialTransactionActivity | null>(null);
  readonly deleteErrorMessage = signal<string | null>(null);
  readonly isDeleting = signal<boolean>(false);
  readonly actionSuccessMessage = signal<string | null>(null);
  readonly selectedRecurrenceTransactionForStopping = signal<FinancialTransactionActivity | null>(null);
  readonly selectedRecurrenceTransactionForEditing = signal<FinancialTransactionActivity | null>(null);
  readonly isStoppingRecurrence = signal(false);
  readonly stopRecurrenceErrorMessage = signal<string | null>(null);
  readonly recurrenceScheduleForEditing = signal<RecurrenceSchedule | null>(null);
  readonly editRecurrenceErrorMessage = signal<string | null>(null);
  readonly recurrenceClosedMessage = signal<string | null>(null);
  readonly isCheckingRecurrence = signal(false);
  readonly selectedContributionForDeletion = signal<SavingsContributionActivity | null>(null);
  readonly selectedContributionForEditing = signal<SavingsContributionActivity | null>(null);
  readonly savingsRecurrenceForEditing = signal<SavingsRecurrenceSchedule | null>(null);
  readonly selectedSavingsForStopping = signal<SavingsContributionActivity | null>(null);
  readonly isDeletingContribution = signal(false);
  readonly deleteContributionErrorMessage = signal<string | null>(null);
  private actionSuccessMessageTimeout: ReturnType<typeof setTimeout> | null = null;

  public async ngOnInit(): Promise<void> {
    await Promise.all([this.loadActivity(), this.loadCategories()]);
  }

  private async loadActivity(): Promise<void> {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.activityItems.set([]);
    this.activitySummary.set(null);
    this.totalCount.set(0);

    try {
      const coupleSpaceOverview = await this.coupleSpaceService.getCurrentCoupleSpace();
      if (!coupleSpaceOverview) {
        this.errorMessage.set('Aún no perteneces a un espacio de pareja.');
        return;
      }
      this.coupleSpaceOverview.set(coupleSpaceOverview);
      const coupleSpaceId = coupleSpaceOverview.coupleSpace.id;

      const userId = this.authService.requireAuthenticatedUserId();
      this.currentUserId.set(userId);
      let creatorId: string | undefined;

      const selectedFilters = this.selectedFilters();

      if (selectedFilters.memberView === 'me') {
        creatorId = userId;
      }
      if (selectedFilters.memberView === 'partner') {
        const partner = coupleSpaceOverview.members.find((member) => member.userId !== userId);
        if (!partner) {
          this.activityItems.set([]);
          return;
        }
        creatorId = partner.userId;
      }

      const { startDate, endDate } = selectedFilters.dateRange;

      const filters: FinancialActivityFilters = {
        coupleSpaceId: coupleSpaceId,
        startDate: startDate,
        endDate: endDate,
        creatorId: creatorId,
        transactionType: selectedFilters.transactionType,
        categoryIds: selectedFilters.categoryIds,
        isSmallExpense: selectedFilters.isSmallExpense,
      };

      const query: FinancialActivityQuery = {
        ...filters,
        page: this.currentPage(),
        pageSize: this.pageSize,
      };

      const [activityResult, activitySummary] = await Promise.all([
        this.financialService.getFinancialActivity(query),
        this.financialService.getFinancialActivitySummary(filters),
      ]);

      this.activityItems.set(activityResult.items);
      this.totalCount.set(activityResult.totalCount);
      this.activitySummary.set(activitySummary);
    } catch {
      this.errorMessage.set('No fue posible cargar la actividad financiera. Inténtalo nuevamente.');
    } finally {
      this.isLoading.set(false);
    }
  }

  private createInitialFilters(): FinancialFilterSelection {
    return {
      memberView: 'me',
      dateRange: this.createCurrentMonthDateRange(),
    };
  }

  private formatDate(year: number, month: number, day: number): string {
    const formattedMonth = String(month + 1).padStart(2, '0');
    const formattedDay = String(day).padStart(2, '0');

    return `${year}-${formattedMonth}-${formattedDay}`;
  }

  public onFiltersChange(filters: FinancialFilterSelection): void {
    const previousFilters = this.selectedFilters();
    const shouldReloadCategories = previousFilters.transactionType !== filters.transactionType;

    this.selectedFilters.set(filters);
    this.currentPage.set(1);

    void Promise.all([
      this.loadActivity(),
      ...(shouldReloadCategories ? [this.loadCategories()] : []),
    ]);
  }

  public onPreviousPage(): void {
    if (this.isLoading() || this.currentPage() === 1) {
      return;
    }
    this.currentPage.update((page) => page - 1);
    void this.loadActivity();
  }

  public onNextPage(): void {
    if (this.isLoading() || this.currentPage() >= this.totalPages()) {
      return;
    }
    this.currentPage.update((page) => page + 1);
    void this.loadActivity();
  }

  public getMemberDisplayName(userId: string): string {
    const displayName = this.coupleSpaceOverview()?.members.find(
      (member) => userId === member.userId,
    )?.displayName;

    if (!displayName) {
      return 'Miembro del espacio';
    }
    return displayName;
  }

  public formatEffectiveDate(effectiveDate: string): string {
    const [yearText, monthText, dayText] = effectiveDate.split('-');

    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);

    const localDate = new Date(year, month - 1, day);

    return new Intl.DateTimeFormat('es-CO', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(localDate);
  }

  private async loadCategories(): Promise<void> {
    const transactionType = this.selectedFilters().transactionType;

    if (transactionType === 'saving') {
      this.categories.set([]);
      this.categoryErrorMessage.set(null);
      this.isLoadingCategories.set(false);
      return;
    }

    this.isLoadingCategories.set(true);
    this.categoryErrorMessage.set(null);

    try {
      const categories =
        await this.financialCategoryService.getCategories(transactionType);

      this.categories.set(categories);
    } catch {
      this.categories.set([]);
      this.categoryErrorMessage.set('No fue posible cargar las categorías.');
    } finally {
      this.isLoadingCategories.set(false);
    }
  }
  private createCurrentMonthDateRange() {
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();

    const startDate = this.formatDate(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
    const endDate = this.formatDate(year, month, lastDayOfMonth);

    return {
      mode: 'month' as const,
      startDate,
      endDate,
    };
  }

  public canManageTransaction(transaction: FinancialActivityItem): boolean {
    return transaction.createdBy === this.currentUserId();
  }

  public onEditTransaction(transaction: FinancialTransactionActivity): void {
    if (!this.canManageTransaction(transaction)) {
      return;
    }

    this.selectedTransactionForEditing.set(transaction);
  }

  public onCloseEdit(): void {
    this.selectedTransactionForEditing.set(null);
  }

  public async onTransactionSaved(): Promise<void> {
    this.onCloseEdit();
    await this.loadActivity();
    this.showActionSuccessMessage('El movimiento se actualizó correctamente.');
  }

  public onRequestDelete(transaction: FinancialTransactionActivity): void {
    if (!this.canManageTransaction(transaction)) {
      return;
    }

    this.selectedTransactionForDeletion.set(transaction);
  }

  public onCloseDelete(): void {
    this.selectedTransactionForDeletion.set(null);
  }

  public async confirmDeleteTransaction(): Promise<void> {
    const id = this.selectedTransactionForDeletion()?.id;
    if (!id) {
      return;
    }

    this.deleteErrorMessage.set(null);
    this.isDeleting.set(true);

    try {
      await this.financialService.deleteTransaction(id);

      this.onCloseDelete();
      await this.loadActivity();
      this.showActionSuccessMessage('El movimiento se eliminó correctamente.');
    } catch {
      this.deleteErrorMessage.set('No fue posible eliminar el movimiento. Inténtalo nuevamente.');
    } finally {
      this.isDeleting.set(false);
    }
  }

  private showActionSuccessMessage(message: string): void {
    if (this.actionSuccessMessageTimeout) {
      clearTimeout(this.actionSuccessMessageTimeout);
    }

    this.actionSuccessMessage.set(message);

    this.actionSuccessMessageTimeout = setTimeout(() => {
      this.actionSuccessMessage.set(null);
      this.actionSuccessMessageTimeout = null;
    }, 3000);
  }

  @HostListener('document:click', ['$event'])
  public closeTransactionActionMenusOnOutsideClick(event: MouseEvent): void {
    const target = event.target;

    if (!(target instanceof Node)) {
      return;
    }

    const openMenus = this.hostElement.nativeElement.querySelectorAll(
      'details[data-transaction-actions][open]',
    ) as NodeListOf<HTMLDetailsElement>;

    openMenus.forEach((menu) => {
      if (!menu.contains(target)) {
        menu.open = false;
      }
    });
  }

  public async onRequestStopRecurrence(transaction: FinancialTransactionActivity): Promise<void> {
    const schedule = await this.loadActiveRecurrence(transaction);
    if (schedule) {
      this.stopRecurrenceErrorMessage.set(null);
      this.selectedRecurrenceTransactionForStopping.set(transaction);
    }
  }

  public onCloseStopRecurrence(): void {
    this.selectedRecurrenceTransactionForStopping.set(null);
    this.stopRecurrenceErrorMessage.set(null);
  }

  public async onConfirmStopRecurrence(): Promise<void> {
    const transaction = this.selectedRecurrenceTransactionForStopping();

    if (this.isStoppingRecurrence()) {
      return;
    }

    if (!transaction?.recurrenceOccurrenceId) {
      return;
    }

    this.isStoppingRecurrence.set(true);
    this.stopRecurrenceErrorMessage.set(null);

    try {
      await this.financialRecurrenceService.stopRecurringTransaction(
        transaction.recurrenceOccurrenceId,
      );
      this.selectedRecurrenceTransactionForStopping.set(null);
      await this.loadActivity();
      this.showActionSuccessMessage('La recurrencia se detuvo correctamente.');
    } catch {
      this.stopRecurrenceErrorMessage.set(
        'No fue posible detener la recurrencia. Inténtalo nuevamente.',
      );
    } finally {
      this.isStoppingRecurrence.set(false);
    }
  }

  public async onRequestEditRecurrence(transaction: FinancialTransactionActivity): Promise<void> {
    if (this.isCheckingRecurrence()) {
      return;
    }
    this.recurrenceScheduleForEditing.set(null);
    this.selectedRecurrenceTransactionForEditing.set(null);
    const schedule = await this.loadActiveRecurrence(transaction);
    if (schedule) {
      this.recurrenceScheduleForEditing.set(schedule);
      this.selectedRecurrenceTransactionForEditing.set(transaction);
    }
  }

  private async loadActiveRecurrence(
    transaction: FinancialTransactionActivity,
  ): Promise<RecurrenceSchedule | null> {
    if (
      this.isCheckingRecurrence() ||
      !this.canManageTransaction(transaction) ||
      !transaction.recurrenceOccurrenceId
    ) {
      return null;
    }

    this.editRecurrenceErrorMessage.set(null);
    this.recurrenceClosedMessage.set(null);
    this.isCheckingRecurrence.set(true);
    try {
      const schedule = await this.financialRecurrenceService.getRecurrenceSchedule(
        transaction.recurrenceOccurrenceId,
      );
      if (!schedule.isActive) {
        this.recurrenceClosedMessage.set(
          'Esta recurrencia ya fue detenida o reemplazada y no se puede modificar.',
        );
        return null;
      }
      return schedule;
    } catch {
      this.editRecurrenceErrorMessage.set(
        'No fue posible cargar la recurrencia. Inténtalo nuevamente.',
      );
      return null;
    } finally {
      this.isCheckingRecurrence.set(false);
    }
  }

  public onCloseEditRecurrence(): void {
    this.selectedRecurrenceTransactionForEditing.set(null);
    this.recurrenceScheduleForEditing.set(null);
  }

  public async onRecurrenceSaved(): Promise<void> {
    this.onCloseEditRecurrence();
    await this.loadActivity();
    this.showActionSuccessMessage('La recurrencia se actualizó correctamente.');
  }

  public onEditContribution(contribution: SavingsContributionActivity): void {
    if (this.canManageTransaction(contribution)) this.selectedContributionForEditing.set(contribution);
  }

  public async requestSavingsRecurrence(contribution: SavingsContributionActivity, action: 'edit' | 'stop'): Promise<void> {
    if (this.isCheckingRecurrence() || !this.canManageTransaction(contribution) || !contribution.recurrenceOccurrenceId) return;
    this.isCheckingRecurrence.set(true);
    this.editRecurrenceErrorMessage.set(null);
    this.recurrenceClosedMessage.set(null);
    try {
      const schedule = await this.savingsRecurrenceService.getSavingsRecurrenceSchedule(contribution.recurrenceOccurrenceId);
      if (!schedule.isActive) {
        this.recurrenceClosedMessage.set('Esta recurrencia ya fue detenida o reemplazada y no se puede modificar.');
        return;
      }
      if (action === 'edit') {
        this.savingsRecurrenceForEditing.set(schedule);
        this.selectedContributionForEditing.set(contribution);
      } else {
        this.stopRecurrenceErrorMessage.set(null);
        this.selectedSavingsForStopping.set(contribution);
      }
    } catch {
      this.editRecurrenceErrorMessage.set('No fue posible cargar la recurrencia. Inténtalo nuevamente.');
    } finally {
      this.isCheckingRecurrence.set(false);
    }
  }

  public closeSavingsEdit(): void {
    this.selectedContributionForEditing.set(null);
    this.savingsRecurrenceForEditing.set(null);
  }

  public async onSavingsRecurrenceSaved(): Promise<void> {
    this.closeSavingsEdit();
    await this.loadActivity();
    this.showActionSuccessMessage('La recurrencia se actualizó correctamente.');
  }

  public async confirmStopSavingsRecurrence(): Promise<void> {
    const contribution = this.selectedSavingsForStopping();
    if (!contribution?.recurrenceOccurrenceId || this.isStoppingRecurrence() || !this.canManageTransaction(contribution)) return;
    this.isStoppingRecurrence.set(true);
    this.stopRecurrenceErrorMessage.set(null);
    try {
      await this.savingsRecurrenceService.stopRecurringSavingsContribution(contribution.recurrenceOccurrenceId);
      this.selectedSavingsForStopping.set(null);
      await this.loadActivity();
      this.showActionSuccessMessage('La recurrencia se detuvo correctamente.');
    } catch {
      this.stopRecurrenceErrorMessage.set('No fue posible detener la recurrencia. Inténtalo nuevamente.');
    } finally {
      this.isStoppingRecurrence.set(false);
    }
  }

  public async onContributionUpdated(): Promise<void> {
    this.selectedContributionForEditing.set(null);
    await this.loadActivity();
    this.showActionSuccessMessage('El aporte se actualizó correctamente.');
  }

  public onRequestDeleteContribution(
    contribution: SavingsContributionActivity,
  ): void {
    if (!this.canManageTransaction(contribution)) {
      return;
    }

    this.deleteContributionErrorMessage.set(null);
    this.selectedContributionForDeletion.set(contribution);
  }

  public onCloseDeleteContribution(): void {
    if (this.isDeletingContribution()) {
      return;
    }

    this.selectedContributionForDeletion.set(null);
    this.deleteContributionErrorMessage.set(null);
  }

  public async confirmDeleteContribution(): Promise<void> {
    const contribution = this.selectedContributionForDeletion();

    if (!contribution || this.isDeletingContribution()) {
      return;
    }

    this.isDeletingContribution.set(true);
    this.deleteContributionErrorMessage.set(null);

    try {
      await this.financialSavingsService.deleteSavingsContribution(
        contribution.id,
      );

      this.selectedContributionForDeletion.set(null);
      await this.loadActivity();
      this.showActionSuccessMessage('El aporte se eliminó correctamente.');
    } catch {
      this.deleteContributionErrorMessage.set(
        'No fue posible eliminar el aporte. Inténtalo nuevamente.',
      );
    } finally {
      this.isDeletingContribution.set(false);
    }
  }
}
