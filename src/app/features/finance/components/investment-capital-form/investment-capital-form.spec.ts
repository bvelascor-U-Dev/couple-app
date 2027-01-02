import { TestBed } from '@angular/core/testing';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import type { FinancialInvestment } from '../../models/investments/financial-investment.model';
import { FinancialInvestmentsService } from '../../services/financial-investments.service';
import { FinancialSavingsService } from '../../services/financial-savings.service';
import { FinancialSavingsWithdrawalService } from '../../services/financial-savings-withdrawal.service';
import { InvestmentCapitalForm } from './investment-capital-form';

describe('InvestmentCapitalForm', () => {
  const investment: FinancialInvestment = {
    id: 'investment-1', coupleSpaceId: 'space-1', createdBy: 'user-1',
    name: 'Negocio', description: null, scope: 'personal', currencyCode: 'COP',
    startDate: '2026-12-01', financedAmount: '0', financingStatus: 'not_financed',
    financingClosedAt: null, status: 'active', closedAt: null,
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  };
  const createContribution = vi.fn();
  const createWithdrawal = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    createContribution.mockResolvedValue({ id: 'capital-1' });
    createWithdrawal.mockResolvedValue({ id: 'withdrawal-1' });
    TestBed.configureTestingModule({
      imports: [InvestmentCapitalForm],
      providers: [
        { provide: CoupleSpaceService, useValue: { getCurrentCoupleSpace: () => Promise.resolve({
          coupleSpace: { id: 'space-1' }, membership: { userId: 'user-1' },
        }) } },
        { provide: FinancialInvestmentsService, useValue: {
          createInvestmentCapitalContribution: createContribution,
        } },
        { provide: FinancialSavingsService, useValue: {
          getSavingsGoals: () => Promise.resolve([{
            id: 'goal-1', name: 'Ahorro', scope: 'personal', createdBy: 'user-1', status: 'active',
          }]),
          getSavingsGoalProgress: () => Promise.resolve([{ goalId: 'goal-1', savedToDate: '100000' }]),
        } },
        { provide: FinancialSavingsWithdrawalService, useValue: {
          createSavingsWithdrawal: createWithdrawal,
        } },
      ],
    });
  });

  it('records additional capital from own money', async () => {
    const fixture = TestBed.createComponent(InvestmentCapitalForm);
    fixture.componentRef.setInput('investment', investment);
    fixture.detectChanges();
    const form = fixture.componentInstance;
    form.capitalForm.patchValue({ amount: 50000, effectiveDate: '2026-12-20', concept: ' Aporte ' });

    await form.onSave();

    expect(createContribution).toHaveBeenCalledWith({
      investmentId: 'investment-1', capitalKind: 'additional', amount: 50000,
      effectiveDate: '2026-12-20', concept: 'Aporte',
    });
    expect(createWithdrawal).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('withdraws savings when additional capital comes from a goal', async () => {
    const fixture = TestBed.createComponent(InvestmentCapitalForm);
    fixture.componentRef.setInput('investment', investment);
    fixture.detectChanges();
    const form = fixture.componentInstance;
    await vi.waitFor(() => expect(form.availableGoals().length).toBe(1));
    form.capitalForm.patchValue({
      source: 'savings', goalId: 'goal-1', amount: 30000, effectiveDate: '2026-12-20',
    });

    await form.onSave();

    expect(createWithdrawal).toHaveBeenCalledWith(expect.objectContaining({
      goalId: 'goal-1', investmentId: 'investment-1', investmentCapitalKind: 'additional',
      financialTransactionId: null, amount: 30000,
    }));
    expect(createContribution).not.toHaveBeenCalled();
    fixture.destroy();
  });
});
