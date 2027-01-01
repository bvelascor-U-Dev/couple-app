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

type HistoryFilter = 'all' | 'return' | 'loan_payment' | 'cost';

@Component({
  selector: 'app-financial-investments-page',
  imports: [CurrencyPipe, DatePipe, DecimalPipe, FinancialInvestmentForm],
  templateUrl: './financial-investments-page.html',
})
export class FinancialInvestmentsPage implements OnInit {
  private readonly investmentService = inject(FinancialInvestmentsService);
  private readonly financialService = inject(FinancialService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);
  private readonly destroyRef = inject(DestroyRef);
  private successMessageTimeout: ReturnType<typeof setTimeout> | null = null;

  readonly investments = signal<FinancialInvestment[]>([]);
  readonly progress = signal<FinancialInvestmentProgress[]>([]);
  readonly overview = signal<CoupleSpaceOverview | null>(null);
  readonly selectedInvestmentId = signal<string | null>(null);
  readonly activity = signal<FinancialTransactionActivity[]>([]);
  readonly capitalContributions = signal<InvestmentCapitalContribution[]>([]);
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
    this.detailsErrorMessage.set(null);
    if (!id) return;

    this.isLoadingDetails.set(true);
    try {
      const [activity, contributions] = await Promise.all([
        this.financialService.getInvestmentActivity(id),
        this.investmentService.getInvestmentCapitalContributions(id),
      ]);
      if (this.selectedInvestmentId() !== id) return;
      this.activity.set(activity);
      this.capitalContributions.set(contributions);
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
