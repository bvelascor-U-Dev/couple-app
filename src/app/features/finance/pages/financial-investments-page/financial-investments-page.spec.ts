import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { TestBed } from '@angular/core/testing';
import { CoupleSpaceService } from '../../../couple-space/services/couple-space.service';
import type { FinancialInvestment } from '../../models/investments/financial-investment.model';
import { FinancialInvestmentsService } from '../../services/financial-investments.service';
import { FinancialService } from '../../services/financial.service';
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
});
