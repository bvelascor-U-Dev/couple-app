import { TestBed } from '@angular/core/testing';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import type { FinancialInvestment } from '../../models/investments/financial-investment.model';
import { FinancialInvestmentsService } from '../../services/financial-investments.service';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { FinancialInvestmentForm } from './financial-investment-form';

describe('FinancialInvestmentForm', () => {
  const createInvestment = vi.fn();
  const updateInvestment = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    createInvestment.mockResolvedValue({ id: 'investment-1' });
    updateInvestment.mockResolvedValue({ id: 'investment-1' });
    TestBed.configureTestingModule({
      imports: [FinancialInvestmentForm],
      providers: [
        { provide: CoupleSpaceService, useValue: { getCurrentCoupleSpace: () => Promise.resolve({
          coupleSpace: { id: 'space-1', currencyCode: 'COP' }, membership: { userId: 'user-1' },
        }) } },
        { provide: FinancialInvestmentsService, useValue: { createInvestment, updateInvestment } },
        { provide: FinancialSavingsService, useValue: {
          getSavingsGoals: () => Promise.resolve([{
            id: 'goal-1', name: 'Capital', scope: 'personal', createdBy: 'user-1', status: 'active',
          }]),
          getSavingsGoalProgress: () => Promise.resolve([{ goalId: 'goal-1', savedToDate: '100000' }]),
        } },
      ],
    });
  });

  it('creates an investment with own money, financing and savings in one request', async () => {
    const fixture = TestBed.createComponent(FinancialInvestmentForm);
    fixture.detectChanges();
    const form = fixture.componentInstance;
    await vi.waitFor(() => expect(form.availableGoals().length).toBe(1));
    form.investmentForm.patchValue({
      name: ' Negocio ', startDate: '2026-12-20', scope: 'shared',
      useOwnMoney: true, ownAmount: 50000,
      useLoan: true, financedAmount: 100000,
      useSavings: true, savingsGoalId: 'goal-1', savingsAmount: 25000,
    });

    await form.onSave();

    expect(createInvestment).toHaveBeenCalledWith({
      name: 'Negocio', description: null, startDate: '2026-12-20', scope: 'shared',
      ownAmount: 50000, financedAmount: 100000, savingsGoalId: 'goal-1', savingsAmount: 25000,
    });
    expect(form.saveErrorMessage()).toBeNull();
    fixture.destroy();
  });

  it('edits metadata without sending capital or a new scope', async () => {
    const investment: FinancialInvestment = {
      id: 'investment-1', coupleSpaceId: 'space-1', createdBy: 'user-1',
      name: 'Negocio', description: null, scope: 'personal', currencyCode: 'COP',
      startDate: '2026-12-01', financedAmount: '100000', financingStatus: 'open',
      financingClosedAt: null, status: 'active', closedAt: null,
      createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    };
    const fixture = TestBed.createComponent(FinancialInvestmentForm);
    fixture.componentRef.setInput('investmentToEdit', investment);
    fixture.detectChanges();
    const form = fixture.componentInstance;
    expect(form.investmentForm.controls.scope.disabled).toBe(true);
    form.investmentForm.patchValue({ name: 'Nuevo nombre', description: ' Actualizado ' });

    await form.onSave();

    expect(updateInvestment).toHaveBeenCalledWith('investment-1', {
      name: 'Nuevo nombre', description: 'Actualizado', startDate: '2026-12-01',
    });
    expect(createInvestment).not.toHaveBeenCalled();
    fixture.destroy();
  });
});
