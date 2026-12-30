import { TestBed } from '@angular/core/testing';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { SavingsGoalForm } from './savings-goal-form';

describe('SavingsGoalForm', () => {
  const create = vi.fn();
  const update = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({ imports: [SavingsGoalForm], providers: [{ provide: FinancialSavingsService, useValue: { createSavingsGoal: create, updateSavingsGoal: update } }] });
  });

  it('creates a shared goal visible to the couple and rejects blank names', async () => {
    const fixture = TestBed.createComponent(SavingsGoalForm);
    fixture.detectChanges();
    const form = fixture.componentInstance;
    form.goalForm.patchValue({ name: '   ', targetAmount: 100, scope: 'shared' });
    await form.onSave();
    expect(create).not.toHaveBeenCalled();
    form.goalForm.patchValue({ name: 'Viaje' });
    create.mockResolvedValue({ id: 'g' });
    const emit = vi.spyOn(form.goalSaved, 'emit');
    await form.onSave();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Viaje', scope: 'shared', visibility: 'couple', status: 'active' }));
    expect(emit).toHaveBeenCalledWith({ id: 'g' });
  });

  it('prefills an existing goal, locks scope and preserves its status', async () => {
    const fixture = TestBed.createComponent(SavingsGoalForm);
    fixture.componentRef.setInput('goalToEdit', { id: 'g', name: 'Regalo', scope: 'personal', visibility: 'private', targetAmount: '500', targetDate: null, status: 'archived' });
    fixture.detectChanges();
    const form = fixture.componentInstance;
    expect(form.goalForm.controls.scope.disabled).toBe(true);
    expect(form.goalForm.controls.targetAmount.value).toBe(500);
    update.mockResolvedValue({ id: 'g' });
    await form.onSave();
    expect(update).toHaveBeenCalledWith('g', expect.objectContaining({ visibility: 'private', status: 'archived' }));
  });
});
