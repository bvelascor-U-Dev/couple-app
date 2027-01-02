import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { TestBed } from '@angular/core/testing';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import type { FinancialInvestment } from '../../models/investments/financial-investment.model';
import { FinancialInvestmentsService } from '../../services/financial-investments.service';
import { FinancialService } from '../../services/financial.service';
import { FinancialSavingsWithdrawalService } from '../../services/financial-savings-withdrawal.service';
import { FinancialInvestmentsPage } from './financial-investments-page';

registerLocaleData(localeEs, 'es-CO');

describe('FinancialInvestmentsPage', () => {
  it('selects the saved investment and hides its success message after five seconds', async () => {
    const investment: FinancialInvestment = {
      id: 'investment-1', coupleSpaceId: 'space-1', createdBy: 'user-1',
      name: 'Negocio', description: null, scope: 'personal', currencyCode: 'COP',
      startDate: '2026-12-01', financedAmount: '0', financingStatus: 'not_financed',
      financingClosedAt: null, status: 'active', closedAt: null,
      createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    };
    TestBed.configureTestingModule({
      imports: [FinancialInvestmentsPage],
      providers: [
        { provide: CoupleSpaceService, useValue: { getCurrentCoupleSpace: () => Promise.resolve({
          coupleSpace: { id: 'space-1' }, membership: { userId: 'user-1' }, members: [],
        }) } },
        { provide: FinancialInvestmentsService, useValue: {
          getInvestments: () => Promise.resolve([investment]),
          getInvestmentsProgress: () => Promise.resolve([]),
          getInvestmentCapitalContributions: () => Promise.resolve([]),
        } },
        { provide: FinancialService, useValue: { getInvestmentActivity: () => Promise.resolve([]) } },
        { provide: FinancialSavingsWithdrawalService, useValue: {
          getSavingsWithdrawalsByInvestment: () => Promise.resolve([]),
        } },
      ],
    });
    const fixture = TestBed.createComponent(FinancialInvestmentsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.isLoading()).toBe(false));
    const page = fixture.componentInstance;
    vi.useFakeTimers();
    try {
      await page.onInvestmentSaved(investment);
      expect(page.selectedInvestmentId()).toBe(investment.id);
      expect(page.successMessage()).toContain('se creó correctamente');
      vi.advanceTimersByTime(4999);
      expect(page.successMessage()).toContain('se creó correctamente');
      vi.advanceTimersByTime(1);
      expect(page.successMessage()).toBeNull();
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });

  it('confirms and marks an active investment loan as paid', async () => {
    const investment: FinancialInvestment = {
      id: 'investment-1', coupleSpaceId: 'space-1', createdBy: 'user-1',
      name: 'Negocio', description: null, scope: 'personal', currencyCode: 'COP',
      startDate: '2026-12-01', financedAmount: '100000', financingStatus: 'open',
      financingClosedAt: null, status: 'active', closedAt: null,
      createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    };
    const markPaid = vi.fn().mockResolvedValue({ ...investment, financingStatus: 'paid' });
    const getInvestments = vi.fn()
      .mockResolvedValueOnce([investment])
      .mockResolvedValue([{ ...investment, financingStatus: 'paid' }]);
    TestBed.configureTestingModule({
      imports: [FinancialInvestmentsPage],
      providers: [
        { provide: CoupleSpaceService, useValue: { getCurrentCoupleSpace: () => Promise.resolve({
          coupleSpace: { id: 'space-1' }, membership: { userId: 'user-1' }, members: [],
        }) } },
        { provide: FinancialInvestmentsService, useValue: {
          getInvestments, getInvestmentsProgress: () => Promise.resolve([]),
          getInvestmentCapitalContributions: () => Promise.resolve([]),
          markInvestmentFinancingPaid: markPaid,
        } },
        { provide: FinancialService, useValue: { getInvestmentActivity: () => Promise.resolve([]) } },
        { provide: FinancialSavingsWithdrawalService, useValue: {
          getSavingsWithdrawalsByInvestment: () => Promise.resolve([]),
        } },
      ],
    });
    const fixture = TestBed.createComponent(FinancialInvestmentsPage);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    await vi.waitFor(() => expect(page.selectedRow()?.investment.id).toBe('investment-1'));

    page.requestInvestmentAction('pay');
    expect(page.investmentActionToConfirm()).toBe('pay');
    expect(markPaid).not.toHaveBeenCalled();
    await page.confirmInvestmentAction();

    expect(markPaid).toHaveBeenCalledWith('investment-1');
    expect(page.selectedRow()?.investment.financingStatus).toBe('paid');
    expect(page.investmentActionToConfirm()).toBeNull();
    fixture.destroy();
  });
});
