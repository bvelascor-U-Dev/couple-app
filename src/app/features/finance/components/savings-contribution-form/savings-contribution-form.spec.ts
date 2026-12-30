import { TestBed } from '@angular/core/testing';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { FinancialSavingsRecurrenceService } from '../../services/financial-savings-recurrence.service';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import { AuthService } from '../../../auth/services/auth.service';
import { SavingsContributionForm } from './savings-contribution-form';

describe('SavingsContributionForm', () => {
  const create = vi.fn();
  const update = vi.fn();
  const createRecurring = vi.fn();
  const getGoals = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    getGoals.mockResolvedValue([{ id: 'own', status: 'active', scope: 'personal', createdBy: 'u' }, { id: 'partner', status: 'active', scope: 'personal', createdBy: 'p' }, { id: 'shared', status: 'active', scope: 'shared', createdBy: 'p' }, { id: 'closed', status: 'archived', scope: 'shared' }]);
    TestBed.configureTestingModule({ imports: [SavingsContributionForm], providers: [
      { provide: FinancialSavingsService, useValue: { getSavingsGoals: getGoals, createSavingsContribution: create, updateSavingsContribution: update } },
      { provide: FinancialSavingsRecurrenceService, useValue: { createRecurringTransaction: createRecurring } },
      { provide: CoupleSpaceService, useValue: { getCurrentCoupleSpace: () => Promise.resolve({ coupleSpace: { id: 's' } }) } },
      { provide: AuthService, useValue: { requireAuthenticatedUserId: () => 'u' } },
    ] });
  });

  it('shows only eligible active goals and saves a preselected manual contribution', async () => {
    const fixture = TestBed.createComponent(SavingsContributionForm);
    fixture.componentRef.setInput('initialGoalId', 'shared');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.isLoadingGoals()).toBe(false));
    const component = fixture.componentInstance;
    expect(component.goals().map((goal) => goal.id)).toEqual(['own', 'shared']);
    expect(component.savingsContributionForm.controls.goalId.value).toBe('shared');
    component.savingsContributionForm.patchValue({ amount: 100, effectiveDate: '2026-12-01', concept: ' viaje ' });
    create.mockResolvedValue({ id: 'c' });
    await component.onSave();
    expect(create).toHaveBeenCalledWith({ goalId: 'shared', amount: 100, effectiveDate: '2026-12-01', concept: 'viaje' });
  });

  it('validates weekly recurrence and passes selected weekdays', async () => {
    const fixture = TestBed.createComponent(SavingsContributionForm);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.isLoadingGoals()).toBe(false));
    const component = fixture.componentInstance;
    component.savingsContributionForm.patchValue({ goalId: 'own', amount: 100, effectiveDate: '2026-12-01', isRecurring: true, frequencyUnit: 'weekly', intervalCount: 2 });
    await component.onSave();
    expect(createRecurring).not.toHaveBeenCalled();
    component.toggleWeekday(3);
    createRecurring.mockResolvedValue('schedule');
    await component.onSave();
    expect(createRecurring).toHaveBeenCalledWith(expect.objectContaining({ goalId: 'own', weekDays: [3], intervalCount: 2 }));
  });

  it('updates an individual contribution even when its goal is archived', async () => {
    const fixture = TestBed.createComponent(SavingsContributionForm);
    fixture.componentRef.setInput('contributionToEdit', { id: 'c', goalId: 'closed', amount: '150', effectiveDate: '2026-12-01', concept: null });
    fixture.detectChanges();
    update.mockResolvedValue({ id: 'c' });
    await fixture.componentInstance.onSave();
    expect(update).toHaveBeenCalledWith('c', { amount: 150, effectiveDate: '2026-12-01', concept: null });
    expect(getGoals).not.toHaveBeenCalled();
  });
});
