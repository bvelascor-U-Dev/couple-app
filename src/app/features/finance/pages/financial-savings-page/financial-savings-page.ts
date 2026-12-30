import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import type {
  SavingsGoal,
  SavingsGoalScope,
  SavingsGoalStatus,
} from '../../models/savings/savings-goals.model';
import type { SavingsGoalProgress } from '../../models/savings/savings-goals-progress.model';
import type { CoupleSpaceOverview } from '../../../couple-space/models/couple-space-overview.model';

@Component({
  selector: 'app-financial-savings-page',
  imports: [CurrencyPipe, DatePipe, DecimalPipe],
  templateUrl: './financial-savings-page.html',
})
export class FinancialSavingsPage implements OnInit {
  private readonly savingsService = inject(FinancialSavingsService);
  private readonly coupleSpaceService = inject(CoupleSpaceService);
  readonly goals = signal<SavingsGoal[]>([]);
  readonly progress = signal<SavingsGoalProgress[]>([]);
  readonly overview = signal<CoupleSpaceOverview | null>(null);
  readonly isLoading = signal(true);
  readonly errorMessage = signal<string | null>(null);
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
        return { goal, progress, percentage, barValue: Math.min(100, Math.max(0, percentage)) };
      });
  });

  ngOnInit(): void {
    void this.loadGoals();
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
    } catch {
      this.errorMessage.set('No fue posible cargar tus metas de ahorro. Inténtalo nuevamente.');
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
