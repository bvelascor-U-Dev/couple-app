import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import type { CoupleSpaceOverview } from '../../../couple-space/models/couple-space-overview.model';
import { FinancialInvestmentForm } from '../../components/financial-investment-form/financial-investment-form';
import type { FinancialTransactionActivity } from '../../models/activity/financial-activity-item.model';
import type { FinancialInvestment } from '../../models/investments/financial-investment.model';
import type { FinancialInvestmentProgress } from '../../models/investments/financial-investment-progress.model';
import type { InvestmentCapitalContribution } from '../../models/investments/investment-capital-contribution.model';
import { FinancialInvestmentsService } from '../../services/financial-investments.service';
import { FinancialService } from '../../services/financial.service';
import { FinancialSavingsWithdrawalService } from '../../services/financial-savings-withdrawal.service';
import type { SavingsWithdrawal } from '../../models/savings/savings-withdrawal.model';
import { InvestmentCapitalForm } from '../../components/investment-capital-form/investment-capital-form';

type HistoryFilter = 'all' | 'return' | 'loan_payment' | 'cost';

@Component({
  selector: 'app-financial-investments-page',
  imports: [CurrencyPipe, DatePipe, DecimalPipe, FinancialInvestmentForm, InvestmentCapitalForm],
  templateUrl: './financial-investments-page.html',
})
export class FinancialInvestmentsPage implements OnInit {
  private readonly investmentService = inject(FinancialInvestmentsService);
  private readonly financialService = inject(FinancialService);
  private readonly withdrawalService = inject(FinancialSavingsWithdrawalService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);
  private readonly destroyRef = inject(DestroyRef);
  private successMessageTimeout: ReturnType<typeof setTimeout> | null = null;

  readonly investments = signal<FinancialInvestment[]>([]);
  readonly progress = signal<FinancialInvestmentProgress[]>([]);
  readonly overview = signal<CoupleSpaceOverview | null>(null);
  readonly selectedInvestmentId = signal<string | null>(null);
  readonly activity = signal<FinancialTransactionActivity[]>([]);
  readonly capitalContributions = signal<InvestmentCapitalContribution[]>([]);
  readonly savingsCapitalWithdrawals = signal<SavingsWithdrawal[]>([]);
  readonly showCapitalForm = signal(false);
  readonly capitalContributionToEdit = signal<InvestmentCapitalContribution | null>(null);
  readonly capitalWithdrawalToEdit = signal<SavingsWithdrawal | null>(null);
  readonly investmentActionToConfirm = signal<'pay' | 'close' | null>(null);
  readonly capitalToDelete = signal<InvestmentCapitalContribution | SavingsWithdrawal | null>(null);
  readonly isProcessingAction = signal(false);
  readonly actionErrorMessage = signal<string | null>(null);
  readonly historyFilter = signal<HistoryFilter>('all');
  readonly isLoading = signal(true);
  readonly isLoadingDetails = signal(false);
  readonly loadErrorMessage = signal<string | null>(null);
  readonly detailsErrorMessage = signal<string | null>(null);
  readonly showInvestmentForm = signal(false);
  readonly investmentToEdit = signal<FinancialInvestment | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly today = this.localDate(new Date());

  readonly rows = computed(() => {
    const progressById = new Map(this.progress().map((item) => [item.investmentId, item]));
    return this.investments()
      .map((investment) => ({ investment, progress: progressById.get(investment.id) }))
      .sort((a, b) =>
        Number(b.investment.status === 'active') - Number(a.investment.status === 'active') ||
        b.investment.createdAt.localeCompare(a.investment.createdAt),
      );
  });
  readonly selectedRow = computed(() =>
    this.rows().find((row) => row.investment.id === this.selectedInvestmentId()) ?? null,
  );
  readonly recoveryBarValue = computed(() =>
    Math.min(100, Math.max(0, Number(this.selectedRow()?.progress?.recoveredPercentage ?? 0))),
  );
  readonly financingBarValue = computed(() =>
    Math.min(100, Math.max(0, Number(this.selectedRow()?.progress?.financingPaymentPercentage ?? 0))),
  );
  readonly hasFinancing = computed(() => Number(this.selectedRow()?.progress?.initialFinancedAmount ?? 0) > 0);
  readonly hasFutureMovements = computed(() =>
    Number(this.selectedRow()?.progress?.futureReturnsRecorded ?? 0) > 0 ||
    Number(this.selectedRow()?.progress?.futurePaymentsRecorded ?? 0) > 0,
  );
  readonly visibleActivity = computed(() =>
    this.activity().filter((item) =>
      this.historyFilter() === 'all' || item.investmentEntryType === this.historyFilter(),
    ),
  );

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => {
      if (this.successMessageTimeout !== null) clearTimeout(this.successMessageTimeout);
    });
    void this.loadInvestments();
  }

  public async loadInvestments(preferredId?: string): Promise<void> {
    this.isLoading.set(true);
    this.loadErrorMessage.set(null);
    try {
      const overview = await this.coupleSpaceService.getCurrentCoupleSpace();
      if (!overview) throw new Error('Couple space not found.');
      const [investments, progress] = await Promise.all([
        this.investmentService.getInvestments(overview.coupleSpace.id),
        this.investmentService.getInvestmentsProgress(overview.coupleSpace.id),
      ]);
      this.overview.set(overview);
      this.investments.set(investments);
      this.progress.set(progress);

      const currentId = preferredId ?? this.selectedInvestmentId();
      const nextId = investments.some((investment) => investment.id === currentId)
        ? currentId
        : this.rows()[0]?.investment.id ?? null;
      this.selectedInvestmentId.set(nextId);
      this.historyFilter.set('all');
      void this.loadSelectedDetails();
    } catch {
      this.loadErrorMessage.set('No fue posible cargar las inversiones. Inténtalo nuevamente.');
    } finally {
      this.isLoading.set(false);
    }
  }

  public selectInvestment(investmentId: string): void {
    if (investmentId === this.selectedInvestmentId()) return;
    this.selectedInvestmentId.set(investmentId);
    this.historyFilter.set('all');
    void this.loadSelectedDetails();
  }

  public async loadSelectedDetails(): Promise<void> {
    const id = this.selectedInvestmentId();
    this.activity.set([]);
    this.capitalContributions.set([]);
    this.savingsCapitalWithdrawals.set([]);
    this.detailsErrorMessage.set(null);
    if (!id) return;

    this.isLoadingDetails.set(true);
    try {
      const [activity, contributions, withdrawals] = await Promise.all([
        this.financialService.getInvestmentActivity(id),
        this.investmentService.getInvestmentCapitalContributions(id),
        this.withdrawalService.getSavingsWithdrawalsByInvestment(id),
      ]);
      if (this.selectedInvestmentId() !== id) return;
      this.activity.set(activity);
      this.capitalContributions.set(contributions);
      this.savingsCapitalWithdrawals.set(withdrawals);
    } catch {
      if (this.selectedInvestmentId() === id) {
        this.detailsErrorMessage.set('No fue posible cargar el historial de esta inversión.');
      }
    } finally {
      if (this.selectedInvestmentId() === id) this.isLoadingDetails.set(false);
    }
  }

  public canManage(investment: FinancialInvestment): boolean {
    return investment.scope === 'shared' || investment.createdBy === this.overview()?.membership.userId;
  }

  public isFuture(date: string): boolean {
    return date > this.today;
  }

  public openCreate(): void {
    this.investmentToEdit.set(null);
    this.successMessage.set(null);
    this.showInvestmentForm.set(true);
  }

  public openEdit(investment: FinancialInvestment): void {
    if (!this.canManage(investment)) return;
    this.investmentToEdit.set(investment);
    this.successMessage.set(null);
    this.showInvestmentForm.set(true);
  }

  public closeForm(): void {
    this.showInvestmentForm.set(false);
    this.investmentToEdit.set(null);
  }

  public async onInvestmentSaved(saved: FinancialInvestment): Promise<void> {
    const wasEditing = this.investmentToEdit() !== null;
    this.closeForm();
    this.showSuccessMessage(wasEditing
      ? 'La inversión se actualizó correctamente.'
      : 'La inversión se creó correctamente.');
    await this.loadInvestments(saved.id);
  }

  public openCapitalForm(contribution?: InvestmentCapitalContribution | SavingsWithdrawal): void {
    const investment = this.selectedRow()?.investment;
    if (!investment || !this.canManage(investment)) return;
    if (!contribution && investment.status !== 'active') return;
    if (contribution && contribution.createdBy !== this.overview()?.membership.userId) return;
    this.capitalContributionToEdit.set(contribution && 'capitalKind' in contribution ? contribution : null);
    this.capitalWithdrawalToEdit.set(contribution && 'goalId' in contribution ? contribution : null);
    this.showCapitalForm.set(true);
  }

  public closeCapitalForm(): void {
    this.showCapitalForm.set(false);
    this.capitalContributionToEdit.set(null);
    this.capitalWithdrawalToEdit.set(null);
  }

  public async onCapitalSaved(): Promise<void> {
    const id = this.selectedInvestmentId();
    const wasEditing = this.capitalContributionToEdit() !== null || this.capitalWithdrawalToEdit() !== null;
    this.closeCapitalForm();
    await this.loadInvestments(id ?? undefined);
    this.showSuccessMessage(wasEditing ? 'El aporte se actualizó correctamente.' : 'El capital se añadió correctamente.');
  }

  public requestInvestmentAction(action: 'pay' | 'close'): void {
    const investment = this.selectedRow()?.investment;
    if (!investment || !this.canManage(investment) || investment.status !== 'active') return;
    if (action === 'pay' && investment.financingStatus !== 'open') return;
    this.actionErrorMessage.set(null);
    this.investmentActionToConfirm.set(action);
  }

  public requestDeleteCapital(contribution: InvestmentCapitalContribution | SavingsWithdrawal): void {
    const investment = this.selectedRow()?.investment;
    if (!investment || !this.canManage(investment) ||
        contribution.createdBy !== this.overview()?.membership.userId) return;
    this.actionErrorMessage.set(null);
    this.capitalToDelete.set(contribution);
  }

  public closeConfirmation(): void {
    if (this.isProcessingAction()) return;
    this.investmentActionToConfirm.set(null);
    this.capitalToDelete.set(null);
    this.actionErrorMessage.set(null);
  }

  public async confirmInvestmentAction(): Promise<void> {
    const action = this.investmentActionToConfirm();
    const investment = this.selectedRow()?.investment;
    if (!action || !investment || !this.canManage(investment) || investment.status !== 'active' ||
        (action === 'pay' && investment.financingStatus !== 'open')) return;
    this.isProcessingAction.set(true);
    this.actionErrorMessage.set(null);
    try {
      if (action === 'pay') {
        await this.investmentService.markInvestmentFinancingPaid(investment.id);
      } else {
        await this.investmentService.closeInvestment(investment.id);
      }
      this.investmentActionToConfirm.set(null);
      await this.loadInvestments(investment.id);
      this.showSuccessMessage(action === 'pay' ? 'El préstamo se marcó como pagado.' : 'La inversión se cerró correctamente.');
    } catch {
      this.actionErrorMessage.set('No fue posible completar la acción. Inténtalo nuevamente.');
    } finally {
      this.isProcessingAction.set(false);
    }
  }

  public async confirmDeleteCapital(): Promise<void> {
    const contribution = this.capitalToDelete();
    const investment = this.selectedRow()?.investment;
    if (!contribution || !investment || !this.canManage(investment) ||
        contribution.createdBy !== this.overview()?.membership.userId) return;
    this.isProcessingAction.set(true);
    this.actionErrorMessage.set(null);
    try {
      if ('goalId' in contribution) {
        await this.withdrawalService.deleteSavingsWithdrawal(contribution.id);
      } else {
        await this.investmentService.deleteInvestmentCapitalContribution(contribution.id);
      }
      this.capitalToDelete.set(null);
      await this.loadInvestments(investment.id);
      this.showSuccessMessage('El aporte se eliminó correctamente.');
    } catch {
      this.actionErrorMessage.set('No fue posible eliminar el aporte. Inténtalo nuevamente.');
    } finally {
      this.isProcessingAction.set(false);
    }
  }

  private showSuccessMessage(message: string): void {
    if (this.successMessageTimeout !== null) clearTimeout(this.successMessageTimeout);
    this.successMessage.set(message);
    this.successMessageTimeout = setTimeout(() => {
      this.successMessage.set(null);
      this.successMessageTimeout = null;
    }, 5000);
  }

  private localDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}
