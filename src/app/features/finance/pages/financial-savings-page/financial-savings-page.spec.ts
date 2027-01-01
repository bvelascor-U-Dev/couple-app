import { TestBed } from '@angular/core/testing';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { FinancialSavingsPage } from './financial-savings-page';
import type { SavingsGoal } from '../../models/savings/savings-goals.model';

registerLocaleData(localeEs, 'es-CO');

describe('FinancialSavingsPage', () => {
  const getGoals = vi.fn();
  const getProgress = vi.fn();
  const update = vi.fn();
  const remove = vi.fn();
  const goal: SavingsGoal = { id: 'g', name: 'Viaje', coupleSpaceId: 's', createdBy: 'u', scope: 'personal', visibility: 'private', targetAmount: '1000', currencyCode: 'COP', targetDate: null, status: 'active', createdAt: '2026-01-01', updatedAt: '2026-01-01' };
  beforeEach(() => {
    vi.clearAllMocks();
    getGoals.mockResolvedValue([goal]);
    getProgress.mockResolvedValue([{ goalId: 'g', totalSaved: '500', savedToDate: '200', percentageAchieved: '50', percentageToDate: '20', remainingToDate: '800' }]);
    TestBed.configureTestingModule({ imports: [FinancialSavingsPage], providers: [
      { provide: FinancialSavingsService, useValue: { getSavingsGoals: getGoals, getSavingsGoalProgress: getProgress, updateSavingsGoal: update, deleteSavingsGoal: remove } },
      { provide: CoupleSpaceService, useValue: { getCurrentCoupleSpace: () => Promise.resolve({ coupleSpace: { id: 's' }, membership: { userId: 'u' }, members: [] }) } },
    ] });
  });

  it('loads distinct progress values and prevents managing another personal goal', async () => {
    const fixture = TestBed.createComponent(FinancialSavingsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.isLoading()).toBe(false));
    const page = fixture.componentInstance;
    expect(page.rows()[0]).toMatchObject({ percentage: 50, percentageToDate: 20 });
    expect(page.canManageGoal({ ...goal, createdBy: 'p' })).toBe(false);
    expect(page.canContribute({ ...goal, status: 'archived' })).toBe(false);
  });

  it('unarchives a goal after confirmation and refreshes', async () => {
    const fixture = TestBed.createComponent(FinancialSavingsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.isLoading()).toBe(false));
    const page = fixture.componentInstance;
    update.mockResolvedValue(goal);
    page.requestAction({ ...goal, status: 'archived' }, 'unarchive');
    expect(update).not.toHaveBeenCalled();
    await page.confirmAction();
    expect(update).toHaveBeenCalledWith('g', expect.objectContaining({ status: 'active' }));
    expect(getGoals).toHaveBeenCalledTimes(2);
    expect(page.pendingAction()).toBeNull();
  });

  it('keeps confirmation open when deletion is blocked by history', async () => {
    const fixture = TestBed.createComponent(FinancialSavingsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.isLoading()).toBe(false));
    const page = fixture.componentInstance;
    remove.mockRejectedValue({ code: '23503' });
    page.requestAction(goal, 'delete');
    await page.confirmAction();
    expect(page.pendingAction()).not.toBeNull();
    expect(page.actionError()).toContain('no se puede eliminar');
  });

  it('keeps the newest success message for five seconds', async () => {
    const fixture = TestBed.createComponent(FinancialSavingsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.isLoading()).toBe(false));
    const page = fixture.componentInstance;
    vi.useFakeTimers();
    try {
      await page.onGoalCreated();
      expect(page.successMessage()).toContain('se creó correctamente');
      vi.advanceTimersByTime(3000);
      await page.onContributionSaved();
      expect(page.successMessage()).toContain('aporte');
      vi.advanceTimersByTime(2000);
      expect(page.successMessage()).toContain('aporte');
      vi.advanceTimersByTime(3000);
      expect(page.successMessage()).toBeNull();
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });
});
