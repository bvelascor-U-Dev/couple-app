import { inject, Service } from '@angular/core';
import { SUPABASE_CLIENT } from '../../../core/supabase/supabase.provider';
import { AuthService } from '../../auth/services/auth.service';
import type {
    FinancialInvestmentInput,
    FinancialInvestmentUpdateInput,
} from '../models/investments/financial-investment.input';
import type {
    FinancialInvestment,
    FinancialInvestmentScope,
    FinancialInvestmentStatus,
    InvestmentFinancingStatus,
} from '../models/investments/financial-investment.model';
import type { FinancialInvestmentProgress } from '../models/investments/financial-investment-progress.model';
import type {
    InvestmentCapitalContribution,
    InvestmentCapitalKind,
} from '../models/investments/investment-capital-contribution.model';
import type {
    InvestmentCapitalContributionInput,
    InvestmentCapitalContributionUpdateInput,
} from '../models/investments/investment-capital-contribution.input';

interface InvestmentRow {
    id: string;
    couple_space_id: string;
    created_by: string;
    name: string;
    description: string | null;
    scope: FinancialInvestmentScope;
    currency_code: string;
    start_date: string;
    financed_amount: number | string;
    financing_status: InvestmentFinancingStatus;
    financing_closed_at: string | null;
    status: FinancialInvestmentStatus;
    closed_at: string | null;
    created_at: string;
    updated_at: string;
}

interface InvestmentProgressRow {
    investment_id: string;
    currency_code: string;
    initial_own_capital: number | string;
    initial_financed_amount: number | string;
    initial_investment_amount: number | string;
    additional_capital: number | string;
    loan_payments_total: number | string;
    investment_costs_total: number | string;
    returns_total: number | string;
    recovery_base: number | string;
    recovered_percentage: number | string | null;
    remaining_to_recover: number | string;
    net_result: number | string;
    surplus: number | string;
    elapsed_months: number;
    average_monthly_return_percentage: number | string | null;
    financing_payment_percentage: number | string | null;
    future_returns_recorded: number | string;
    future_payments_recorded: number | string;
}

interface InvestmentCapitalContributionRow {
    id: string;
    investment_id: string;
    couple_space_id: string;
    created_by: string;
    capital_kind: InvestmentCapitalKind;
    amount: number | string;
    currency_code: string;
    effective_date: string;
    concept: string | null;
    created_at: string;
    updated_at: string;
}

@Service()
export class FinancialInvestmentsService {
    private readonly supabase = inject(SUPABASE_CLIENT);
    private readonly authService = inject(AuthService);

    private mapInvestmentRowToModel(row: InvestmentRow): FinancialInvestment {
        return {
            id: row.id,
            coupleSpaceId: row.couple_space_id,
            createdBy: row.created_by,
            name: row.name,
            description: row.description,
            scope: row.scope,
            currencyCode: row.currency_code,
            startDate: row.start_date,
            financedAmount: String(row.financed_amount),
            financingStatus: row.financing_status,
            financingClosedAt: row.financing_closed_at,
            status: row.status,
            closedAt: row.closed_at,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        };
    }

    private mapInvestmentProgressRowToModel(row: InvestmentProgressRow): FinancialInvestmentProgress {
        return {
            investmentId: row.investment_id,
            currencyCode: row.currency_code,
            initialOwnCapital: String(row.initial_own_capital),
            initialFinancedAmount: String(row.initial_financed_amount),
            initialInvestmentAmount: String(row.initial_investment_amount),
            additionalCapital: String(row.additional_capital),
            loanPaymentsTotal: String(row.loan_payments_total),
            investmentCostsTotal: String(row.investment_costs_total),
            returnsTotal: String(row.returns_total),
            recoveryBase: String(row.recovery_base),
            recoveredPercentage: row.recovered_percentage === null
                ? null
                : String(row.recovered_percentage),
            remainingToRecover: String(row.remaining_to_recover),
            netResult: String(row.net_result),
            surplus: String(row.surplus),
            elapsedMonths: row.elapsed_months,
            averageMonthlyReturnPercentage: row.average_monthly_return_percentage === null
                ? null
                : String(row.average_monthly_return_percentage),
            financingPaymentPercentage: row.financing_payment_percentage === null
                ? null
                : String(row.financing_payment_percentage),
            futureReturnsRecorded: String(row.future_returns_recorded),
            futurePaymentsRecorded: String(row.future_payments_recorded),
        };
    }

    private mapInvestmentCapitalContributionRowToModel(
        row: InvestmentCapitalContributionRow,
    ): InvestmentCapitalContribution {
        return {
            id: row.id,
            investmentId: row.investment_id,
            coupleSpaceId: row.couple_space_id,
            createdBy: row.created_by,
            capitalKind: row.capital_kind,
            amount: String(row.amount),
            currencyCode: row.currency_code,
            effectiveDate: row.effective_date,
            concept: row.concept,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        };
    }

    public async getInvestments(coupleSpaceId: string): Promise<FinancialInvestment[]> {
        this.authService.requireAuthenticatedUserId();

        const spaceId = coupleSpaceId?.trim();
        if (!spaceId) {
            throw new Error('A couple space identifier is required.');
        }

        const { data, error } = await this.supabase
            .from('financial_investments')
            .select('*')
            .eq('couple_space_id', spaceId)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false });

        if (error) {
            throw error;
        }

        const rows = (data ?? []) as InvestmentRow[];
        return rows.map((row) => this.mapInvestmentRowToModel(row));
    }

    public async getInvestmentsProgress(
        coupleSpaceId: string,
        cutoffDate?: string,
    ): Promise<FinancialInvestmentProgress[]> {
        this.authService.requireAuthenticatedUserId();

        const spaceId = coupleSpaceId?.trim();
        if (!spaceId) {
            throw new Error('A couple space identifier is required.');
        }

        const normalizedCutoffDate = cutoffDate?.trim() || '';
        if (normalizedCutoffDate) {
            const parsedDate = new Date(`${normalizedCutoffDate}T00:00:00Z`);
            if (
                !/^\d{4}-\d{2}-\d{2}$/.test(normalizedCutoffDate)
                || !Number.isFinite(parsedDate.getTime())
                || parsedDate.toISOString().slice(0, 10) !== normalizedCutoffDate
            ) {
                throw new Error('A valid cutoff date in YYYY-MM-DD format is required.');
            }
        }

        const { data, error } = await this.supabase.rpc('get_financial_investments_progress', {
            p_couple_space_id: spaceId,
            p_as_of_date: normalizedCutoffDate || undefined,
        });

        if (error) {
            throw error;
        }
        if (!data) {
            throw new Error('Investment progress did not return a result.');
        }

        const rows = data as InvestmentProgressRow[];
        return rows.map((row) => this.mapInvestmentProgressRowToModel(row));
    }

    public async createInvestment(input: FinancialInvestmentInput): Promise<FinancialInvestment> {
        this.authService.requireAuthenticatedUserId();

        const details = this.normalizeInvestmentDetails(input, true);

        if (input.scope !== 'personal' && input.scope !== 'shared') {
            throw new Error('A valid investment scope is required.');
        }

        const fundingAmounts = [input.ownAmount, input.financedAmount, input.savingsAmount];
        if (fundingAmounts.some((amount) => !Number.isFinite(amount) || amount < 0)) {
            throw new Error('Funding amounts must be non-negative finite numbers.');
        }
        if (fundingAmounts.every((amount) => amount === 0)) {
            throw new Error('At least one positive funding amount is required.');
        }

        const savingsGoalId = input.savingsGoalId?.trim() || null;
        if ((savingsGoalId !== null) !== (input.savingsAmount > 0)) {
            throw new Error('A savings goal and its positive funding amount must be supplied together.');
        }

        const { data, error } = await this.supabase
            .rpc('create_financial_investment', {
                p_name: details.name,
                p_scope: input.scope,
                // Undefined is omitted from the JSON request so the RPC uses CURRENT_DATE.
                p_start_date: details.startDate || undefined,
                p_description: details.description,
                p_own_amount: input.ownAmount,
                p_financed_amount: input.financedAmount,
                p_savings_goal_id: savingsGoalId,
                p_savings_amount: input.savingsAmount,
            })
            .select('*')
            .single();

        if (error) {
            throw error;
        }
        if (!data) {
            throw new Error('Investment creation did not return a record.');
        }

        return this.mapInvestmentRowToModel(data as InvestmentRow);
    }

    public async updateInvestment(
        investmentId: string,
        input: FinancialInvestmentUpdateInput,
    ): Promise<FinancialInvestment> {
        this.authService.requireAuthenticatedUserId();

        const id = investmentId?.trim();
        if (!id) {
            throw new Error('An investment identifier is required.');
        }
        const details = this.normalizeInvestmentDetails(input);

        const { data, error } = await this.supabase
            .from('financial_investments')
            .update({
                name: details.name,
                description: details.description,
                start_date: details.startDate,
            })
            .eq('id', id)
            .select('*')
            .single();

        if (error) {
            throw error;
        }
        if (!data) {
            throw new Error('Investment update did not return a record.');
        }

        return this.mapInvestmentRowToModel(data as InvestmentRow);
    }

    public async markInvestmentFinancingPaid(investmentId: string): Promise<FinancialInvestment> {
        this.authService.requireAuthenticatedUserId();

        const id = investmentId?.trim();
        if (!id) {
            throw new Error('An investment identifier is required.');
        }

        const { data, error } = await this.supabase
            .rpc('mark_investment_financing_paid', { p_investment_id: id })
            .select('*')
            .single();

        if (error) {
            throw error;
        }
        if (!data) {
            throw new Error('Marking investment financing as paid did not return a record.');
        }

        return this.mapInvestmentRowToModel(data as InvestmentRow);
    }

    public async closeInvestment(investmentId: string): Promise<FinancialInvestment> {
        this.authService.requireAuthenticatedUserId();

        const id = investmentId?.trim();
        if (!id) {
            throw new Error('An investment identifier is required.');
        }

        const { data, error } = await this.supabase
            .rpc('close_financial_investment', { p_investment_id: id })
            .select('*')
            .single();

        if (error) {
            throw error;
        }
        if (!data) {
            throw new Error('Investment closure did not return a record.');
        }

        return this.mapInvestmentRowToModel(data as InvestmentRow);
    }

    public async getInvestmentCapitalContributions(
        investmentId: string,
    ): Promise<InvestmentCapitalContribution[]> {
        this.authService.requireAuthenticatedUserId();

        const id = investmentId?.trim();
        if (!id) {
            throw new Error('An investment identifier is required.');
        }

        const { data, error } = await this.supabase
            .from('investment_capital_contributions')
            .select('*')
            .eq('investment_id', id)
            .order('effective_date', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false });

        if (error) {
            throw error;
        }

        const rows = (data ?? []) as InvestmentCapitalContributionRow[];
        return rows.map((row) => this.mapInvestmentCapitalContributionRowToModel(row));
    }

    public async createInvestmentCapitalContribution(
        input: InvestmentCapitalContributionInput,
    ): Promise<InvestmentCapitalContribution> {
        this.authService.requireAuthenticatedUserId();

        if (!input) {
            throw new Error('Investment capital contribution details are required.');
        }
        const investmentId = input.investmentId?.trim();
        if (!investmentId) {
            throw new Error('An investment identifier is required.');
        }
        if (input.capitalKind !== 'initial' && input.capitalKind !== 'additional') {
            throw new Error('A valid investment capital kind is required.');
        }
        if (!Number.isFinite(input.amount) || input.amount <= 0) {
            throw new Error('Capital contribution amount must be a positive finite number.');
        }

        const effectiveDate = input.effectiveDate?.trim() || '';
        const parsedDate = new Date(`${effectiveDate}T00:00:00Z`);
        if (
            !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)
            || !Number.isFinite(parsedDate.getTime())
            || parsedDate.toISOString().slice(0, 10) !== effectiveDate
        ) {
            throw new Error('A valid contribution effective date in YYYY-MM-DD format is required.');
        }

        const concept = input.concept?.trim() || null;
        if (concept !== null && concept.length > 180) {
            throw new Error('Capital contribution concept cannot exceed 180 characters.');
        }

        const { data, error } = await this.supabase
            .from('investment_capital_contributions')
            .insert({
                investment_id: investmentId,
                capital_kind: input.capitalKind,
                amount: input.amount,
                effective_date: effectiveDate,
                concept,
            })
            .select('*')
            .single();

        if (error) {
            throw error;
        }
        if (!data) {
            throw new Error('Capital contribution creation did not return a record.');
        }

        return this.mapInvestmentCapitalContributionRowToModel(data as InvestmentCapitalContributionRow);
    }

    public async updateInvestmentCapitalContribution(
        contributionId: string,
        input: InvestmentCapitalContributionUpdateInput,
    ): Promise<InvestmentCapitalContribution> {
        const userId = this.authService.requireAuthenticatedUserId();

        const id = contributionId?.trim();
        if (!id) {
            throw new Error('An investment capital contribution identifier is required.');
        }
        if (!input) {
            throw new Error('Investment capital contribution details are required.');
        }
        if (!Number.isFinite(input.amount) || input.amount <= 0) {
            throw new Error('Capital contribution amount must be a positive finite number.');
        }

        const effectiveDate = input.effectiveDate?.trim() || '';
        const parsedDate = new Date(`${effectiveDate}T00:00:00Z`);
        if (
            !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)
            || !Number.isFinite(parsedDate.getTime())
            || parsedDate.toISOString().slice(0, 10) !== effectiveDate
        ) {
            throw new Error('A valid contribution effective date in YYYY-MM-DD format is required.');
        }

        const concept = input.concept?.trim() || null;
        if (concept !== null && concept.length > 180) {
            throw new Error('Capital contribution concept cannot exceed 180 characters.');
        }

        const { data, error } = await this.supabase
            .from('investment_capital_contributions')
            .update({
                amount: input.amount,
                effective_date: effectiveDate,
                concept,
            })
            .eq('id', id)
            .eq('created_by', userId)
            .select('*')
            .single();

        if (error) {
            throw error;
        }
        if (!data) {
            throw new Error('Capital contribution update did not return a record.');
        }

        return this.mapInvestmentCapitalContributionRowToModel(data as InvestmentCapitalContributionRow);
    }

    public async deleteInvestmentCapitalContribution(contributionId: string): Promise<void> {
        const userId = this.authService.requireAuthenticatedUserId();

        const id = contributionId?.trim();
        if (!id) {
            throw new Error('An investment capital contribution identifier is required.');
        }

        const { data, error } = await this.supabase
            .from('investment_capital_contributions')
            .delete()
            .eq('id', id)
            .eq('created_by', userId)
            .select('id')
            .single();

        if (error) {
            throw error;
        }
        if (!data) {
            throw new Error('Capital contribution deletion did not return a record.');
        }
    }

    private normalizeInvestmentDetails(
        input: FinancialInvestmentUpdateInput,
        allowEmptyStartDate = false,
    ): FinancialInvestmentUpdateInput {
        if (!input) {
            throw new Error('Investment details are required.');
        }

        const name = input.name?.trim() || '';
        const description = input.description?.trim() || null;
        const startDate = input.startDate?.trim() || '';

        if (!name || name.length > 120) {
            throw new Error('The investment name must contain between 1 and 120 characters.');
        }
        if (description !== null && description.length > 1000) {
            throw new Error('The investment description cannot exceed 1000 characters.');
        }
        if (!startDate && !allowEmptyStartDate) {
            throw new Error('An investment start date is required.');
        }
        if (startDate) {
            const parsedDate = new Date(`${startDate}T00:00:00Z`);
            if (
                !/^\d{4}-\d{2}-\d{2}$/.test(startDate)
                || !Number.isFinite(parsedDate.getTime())
                || parsedDate.toISOString().slice(0, 10) !== startDate
            ) {
                throw new Error('A valid investment start date in YYYY-MM-DD format is required.');
            }
        }

        return { name, description, startDate };
    }
}
