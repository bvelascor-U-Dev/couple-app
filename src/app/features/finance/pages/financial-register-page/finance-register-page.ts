import { Component, signal } from '@angular/core';
import { FinancialTransactionFormComponent } from '../../components/financial-transaction-form/financial-transaction-form.component';
import { SavingsContributionForm } from '../../components/savings-contribution-form/savings-contribution-form';
import type { FinancialActivityType } from '../../models/activity/financial-activity-type.model';

@Component({
  selector: 'app-finance-page',
  imports: [FinancialTransactionFormComponent, SavingsContributionForm],
  templateUrl: './finance-register-page.html',
})
export class FinanceRegisterPage {
  readonly selectedType = signal<FinancialActivityType>('expense');
}
