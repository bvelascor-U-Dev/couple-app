import { Component, computed, DestroyRef, ElementRef, HostListener, inject, OnInit, signal } from '@angular/core';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import { SavingsGoalForm } from '../../components/savings-goal-form/savings-goal-form';
import { SavingsContributionForm } from '../../components/savings-contribution-form/savings-contribution-form';
import type {
  SavingsGoal,
  SavingsGoalScope,
  SavingsGoalStatus,
} from '../../models/savings/savings-goals.model';
import type { SavingsGoalProgress } from '../../models/savings/savings-goals-progress.model';
import type { CoupleSpaceOverview } from '../../../couple-space/models/couple-space-overview.model';

@Component({
  selector: 'app-financial-savings-page',
  imports: [CurrencyPipe, DatePipe, DecimalPipe, SavingsGoalForm, SavingsContributionForm],
  templateUrl: './financial-savings-page.html',
})
export class FinancialSavingsPage implements OnInit {
  private readonly savingsService = inject(FinancialSavingsService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);
  private successMessageTimeout: ReturnType<typeof setTimeout> | null = null;
  readonly goals = signal<SavingsGoal[]>([]);
  readonly progress = signal<SavingsGoalProgress[]>([]);
  readonly overview = signal<CoupleSpaceOverview | null>(null);
  readonly isLoading = signal(true);
  readonly errorMessage = signal<string | null>(null);
  readonly showCreateGoal = signal(false);
  readonly goalToEdit = signal<SavingsGoal | null>(null);
  readonly goalForContribution = signal<SavingsGoal | null>(null);
  readonly pendingAction = signal<{ goal: SavingsGoal; action: 'archive' | 'unarchive' | 'delete' } | null>(null);
  readonly isActing = signal(false);
  readonly actionError = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly selectedScope = signal<SavingsGoalScope | 'all'>('all');
  readonly selectedStatus = signal<SavingsGoalStatus | 'all'>('all');
  readonly scopeOptions = [
    { value: 'all', label: 'Todos' },
    { value: 'personal', label: 'Personal' },
    { value: 'shared', label: 'Compartido' },
  ] as const;
  readonly statusOptions = [
    { value: 'all', label: 'Todos' },
    { value: 'active', label: 'Activas' },
    { value: 'completed', label: 'Completadas' },
    { value: 'archived', label: 'Archivadas' },
  ] as const;
  readonly rows = computed(() => {
    const progressById = new Map(this.progress().map((item) => [item.goalId, item]));
    return this.goals()
      .filter(
        (goal) =>
          (this.selectedScope() === 'all' || goal.scope === this.selectedScope()) &&
          (this.selectedStatus() === 'all' || goal.status === this.selectedStatus()),
      )
      .map((goal) => {
        const progress = progressById.get(goal.id);
        const percentage = Number(progress?.percentageAchieved ?? 0);
        const percentageToDate = Number(progress?.percentageToDate ?? 0);
        return { goal, progress, percentage, percentageToDate, barValue: Math.min(100, Math.max(0, percentage)), barValueToDate: Math.min(100, Math.max(0, percentageToDate)) };
      });
  });

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => {
      if (this.successMessageTimeout !== null) clearTimeout(this.successMessageTimeout);
    });
    void this.loadGoals();
  }

  public async onGoalCreated(): Promise<void> {
    const editing = this.goalToEdit() !== null;
    this.showCreateGoal.set(false);
    this.goalToEdit.set(null);
    this.selectedScope.set('all');
    this.selectedStatus.set('all');
    this.showSuccessMessage(editing ? 'La meta se actualizó correctamente.' : 'La meta se creó correctamente.');
    await this.loadGoals();
  }

  public canManageGoal(goal: SavingsGoal): boolean {
    return goal.scope === 'shared' || goal.createdBy === this.overview()?.membership.userId;
  }

  public canContribute(goal: SavingsGoal): boolean {
    return goal.status === 'active' && this.canManageGoal(goal);
  }

  public openEdit(goal: SavingsGoal): void {
    if (!this.canManageGoal(goal)) return;
    this.successMessage.set(null);
    this.goalToEdit.set(goal);
    this.showCreateGoal.set(true);
  }

  public closeGoalForm(): void {
    this.showCreateGoal.set(false);
    this.goalToEdit.set(null);
  }

  public requestAction(goal: SavingsGoal, action: 'archive' | 'unarchive' | 'delete'): void {
    if (!this.canManageGoal(goal)) return;
    this.successMessage.set(null);
    this.actionError.set(null);
    this.pendingAction.set({ goal, action });
  }

  public async confirmAction(): Promise<void> {
    const pending = this.pendingAction();
    if (!pending || this.isActing() || !this.canManageGoal(pending.goal)) return;
    this.isActing.set(true);
    this.actionError.set(null);
    try {
      const { goal, action } = pending;
      if (action === 'delete') {
        await this.savingsService.deleteSavingsGoal(goal.id);
      } else {
        await this.savingsService.updateSavingsGoal(goal.id, {
          name: goal.name,
          targetAmount: Number(goal.targetAmount),
          targetDate: goal.targetDate,
          visibility: goal.visibility,
          status: action === 'unarchive' ? 'active' : 'archived',
        });
      }
      this.pendingAction.set(null);
      this.showSuccessMessage(action === 'delete' ? 'La meta se eliminó correctamente.' : action === 'unarchive' ? 'La meta se desarchivó correctamente.' : 'La meta se archivó correctamente.');
      await this.loadGoals();
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      this.actionError.set(pending.action === 'delete' && code === '23503'
        ? 'Esta meta tiene aportes o recurrencias asociadas y no se puede eliminar. Puedes archivarla para conservar su historial.'
        : 'No fue posible completar la acción. Inténtalo nuevamente.');
    } finally {
      this.isActing.set(false);
    }
  }

  public async onContributionSaved(): Promise<void> {
    this.goalForContribution.set(null);
    this.showSuccessMessage('El aporte se registró correctamente.');
    await this.loadGoals();
  }

  private showSuccessMessage(message: string): void {
    if (this.successMessageTimeout !== null) clearTimeout(this.successMessageTimeout);
    this.successMessage.set(message);
    this.successMessageTimeout = setTimeout(() => {
      this.successMessage.set(null);
      this.successMessageTimeout = null;
    }, 5000);
  }

  @HostListener('document:click', ['$event'])
  public closeMenus(event: MouseEvent): void {
    if (!(event.target instanceof Node)) return;
    (this.host.nativeElement as HTMLElement).querySelectorAll<HTMLDetailsElement>('details[data-goal-actions][open]').forEach((menu) => {
      if (!menu.contains(event.target as Node)) menu.open = false;
    });
  }

  public async loadGoals(): Promise<void> {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    try {
      const overview = await this.coupleSpaceService.getCurrentCoupleSpace();
      this.overview.set(overview);
      if (!overview) {
        this.goals.set([]);
        this.progress.set([]);
        return;
      }
      const [goals, progress] = await Promise.all([
        this.savingsService.getSavingsGoals(overview.coupleSpace.id),
        this.savingsService.getSavingsGoalProgress(overview.coupleSpace.id),
      ]);
      this.goals.set(
        goals.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)),
      );
      this.progress.set(progress);
    } catch (error) {
      this.errorMessage.set(error instanceof Error && error.message === 'SAVINGS_PROGRESS_MIGRATION_REQUIRED'
        ? 'No fue posible cargar el avance actualizado de las metas. La base de datos necesita actualizarse.'
        : 'No fue posible cargar tus metas de ahorro. Inténtalo nuevamente.');
    } finally {
      this.isLoading.set(false);
    }
  }

  public memberName(userId: string): string {
    return (
      this.overview()?.members.find((member) => member.userId === userId)?.displayName ??
      'Miembro del espacio'
    );
  }

  public partnerName(): string {
    const overview = this.overview();
    return (
      overview?.members.find((member) => member.userId !== overview.membership.userId)
        ?.displayName ?? 'Tu pareja'
    );
  }
}
