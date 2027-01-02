-- Investments and savings withdrawals. Funding is separate from monthly
-- income/expenses; repayments and returns use the existing transaction flow.
CREATE TABLE public.financial_investments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    couple_space_id UUID NOT NULL
        REFERENCES public.couple_spaces(id)
        ON DELETE CASCADE,

    created_by UUID NOT NULL
        REFERENCES auth.users(id)
        ON DELETE RESTRICT,

    name TEXT NOT NULL
        CHECK (CHAR_LENGTH(TRIM(name)) BETWEEN 1 AND 120),

    description TEXT
        CHECK (
            description IS NULL
            OR CHAR_LENGTH(TRIM(description)) BETWEEN 1 AND 1000
        ),

    scope TEXT NOT NULL
        CHECK (scope IN ('personal', 'shared')),

    currency_code TEXT NOT NULL
        REFERENCES public.financial_currencies(code)
        ON DELETE RESTRICT,

    start_date DATE NOT NULL DEFAULT CURRENT_DATE
        CHECK (isfinite(start_date)),

    financed_amount NUMERIC(18,4) NOT NULL DEFAULT 0
        CHECK (financed_amount >= 0 AND financed_amount <> 'NaN'::NUMERIC),
    financing_status TEXT NOT NULL DEFAULT 'not_financed'
        CHECK (financing_status IN ('not_financed', 'open', 'paid')),
    financing_closed_at TIMESTAMPTZ,

    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'closed')),

    closed_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT financial_investments_financing_check CHECK (
        (financed_amount = 0 AND financing_status = 'not_financed'
            AND financing_closed_at IS NULL)
        OR (financed_amount > 0 AND financing_status = 'open'
            AND financing_closed_at IS NULL)
        OR (financed_amount > 0 AND financing_status = 'paid'
            AND financing_closed_at IS NOT NULL)
    ),
    CONSTRAINT financial_investments_closure_check CHECK (
        (status = 'active' AND closed_at IS NULL)
        OR
        (status = 'closed' AND closed_at IS NOT NULL)
    )
);

ALTER TABLE public.financial_investments
ENABLE ROW LEVEL SECURITY;

REVOKE ALL
ON TABLE public.financial_investments
FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.set_financial_investment_context()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_id UUID := auth.uid();
    caller_space_id UUID;
    space_currency TEXT;
BEGIN
    IF caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        SELECT membership.couple_space_id, space.currency_code
        INTO caller_space_id, space_currency
        FROM public.couple_space_memberships AS membership
        JOIN public.couple_spaces AS space
            ON space.id = membership.couple_space_id
        WHERE membership.user_id = caller_id;

        IF caller_space_id IS NULL THEN
            RAISE EXCEPTION
                'A couple space is required to create investments.';
        END IF;

        IF NEW.status IS DISTINCT FROM 'active'
           OR NEW.closed_at IS NOT NULL THEN
            RAISE EXCEPTION
                'A new investment must start as active.';
        END IF;

        NEW.created_by := caller_id;
        NEW.couple_space_id := caller_space_id;
        NEW.currency_code := space_currency;
        NEW.created_at := now();
        NEW.updated_at := now();
        NEW.financing_status := CASE
            WHEN NEW.financed_amount > 0 THEN 'open' ELSE 'not_financed'
        END;
        NEW.financing_closed_at := NULL;
    ELSE
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.created_by IS DISTINCT FROM OLD.created_by
           OR NEW.couple_space_id IS DISTINCT FROM OLD.couple_space_id
           OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
           OR NEW.financed_amount IS DISTINCT FROM OLD.financed_amount
           OR NEW.scope IS DISTINCT FROM OLD.scope
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION
                'Investment identity, ownership, scope and currency cannot be changed.';
        END IF;
    END IF;

    IF public.is_couple_space_member(NEW.couple_space_id) IS NOT TRUE THEN
        RAISE EXCEPTION
            'You are not authorized to manage this investment.';
    END IF;

    IF NEW.scope = 'personal'
       AND NEW.created_by IS DISTINCT FROM caller_id THEN
        RAISE EXCEPTION
            'Only the owner can manage a personal investment.';
    END IF;

    NEW.name := trim(NEW.name);
    NEW.description := NULLIF(trim(NEW.description), '');

    RETURN NEW;
END;
$$;

CREATE TRIGGER set_financial_investments_context
BEFORE INSERT OR UPDATE ON public.financial_investments
FOR EACH ROW
EXECUTE FUNCTION public.set_financial_investment_context();

CREATE TRIGGER set_financial_investments_updated_at
BEFORE UPDATE ON public.financial_investments
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

REVOKE EXECUTE
ON FUNCTION public.set_financial_investment_context()
FROM PUBLIC, anon, authenticated;

CREATE POLICY "Members can view investments in their couple space"
ON public.financial_investments
FOR SELECT
TO authenticated
USING (
    public.is_couple_space_member(couple_space_id)
);

CREATE POLICY "Members can create their own investments"
ON public.financial_investments
FOR INSERT
TO authenticated
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
);

CREATE POLICY "Members can update shared or owned personal investments"
ON public.financial_investments
FOR UPDATE
TO authenticated
USING (
    public.is_couple_space_member(couple_space_id)
    AND (
        scope = 'shared'
        OR created_by = (SELECT auth.uid())
    )
)
WITH CHECK (
    public.is_couple_space_member(couple_space_id)
    AND (
        scope = 'shared'
        OR created_by = (SELECT auth.uid())
    )
);

GRANT SELECT
ON TABLE public.financial_investments
TO authenticated;

-- Creation goes through create_financial_investment so initial funding and
-- the investment are committed together, never as an empty partial record.

GRANT UPDATE (
    name,
    description,
    start_date
)
ON TABLE public.financial_investments
TO authenticated;

CREATE INDEX financial_investments_space_created_idx
ON public.financial_investments (
    couple_space_id,
    created_at DESC,
    id DESC
);

CREATE TABLE public.savings_withdrawals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    goal_id UUID NOT NULL
        REFERENCES public.savings_goals(id)
        ON DELETE RESTRICT,

    couple_space_id UUID NOT NULL
        REFERENCES public.couple_spaces(id)
        ON DELETE CASCADE,

    created_by UUID NOT NULL
        REFERENCES auth.users(id)
        ON DELETE RESTRICT,

    amount NUMERIC(18,4) NOT NULL
        CHECK (amount > 0 AND amount <> 'NaN'::NUMERIC),

    currency_code TEXT NOT NULL
        REFERENCES public.financial_currencies(code)
        ON DELETE RESTRICT,

    effective_date DATE NOT NULL DEFAULT CURRENT_DATE
        CHECK (isfinite(effective_date)),

    concept TEXT
        CHECK (
            concept IS NULL
            OR CHAR_LENGTH(TRIM(concept)) BETWEEN 1 AND 180
        ),

    financial_transaction_id UUID
        REFERENCES public.financial_transactions(id)
        ON DELETE RESTRICT,

    investment_id UUID
        REFERENCES public.financial_investments(id)
        ON DELETE RESTRICT,

    investment_capital_kind TEXT
        CHECK (investment_capital_kind IN ('initial', 'additional')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT savings_withdrawals_destination_check CHECK (
        (
            financial_transaction_id IS NOT NULL
            AND investment_id IS NULL
            AND investment_capital_kind IS NULL
        )
        OR
        (
            financial_transaction_id IS NULL
            AND investment_id IS NOT NULL
            AND investment_capital_kind IS NOT NULL
        )
    )
);

ALTER TABLE public.savings_withdrawals
ENABLE ROW LEVEL SECURITY;

REVOKE ALL
ON TABLE public.savings_withdrawals
FROM PUBLIC, anon, authenticated;

CREATE INDEX savings_withdrawals_goal_date_idx
ON public.savings_withdrawals (goal_id, effective_date);

CREATE INDEX savings_withdrawals_transaction_idx
ON public.savings_withdrawals (financial_transaction_id)
WHERE financial_transaction_id IS NOT NULL;

CREATE INDEX savings_withdrawals_investment_idx
ON public.savings_withdrawals (investment_id)
WHERE investment_id IS NOT NULL;

CREATE FUNCTION public.lock_savings_goal_for_balance_change()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    affected_goal_id UUID;
BEGIN
    IF TG_OP = 'DELETE' THEN
        affected_goal_id := OLD.goal_id;
    ELSE
        affected_goal_id := NEW.goal_id;
    END IF;

    PERFORM 1
    FROM public.savings_goals
    WHERE id = affected_goal_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The savings goal does not exist.';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.lock_savings_goal_for_balance_change()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER a_lock_savings_contributions_balance
BEFORE INSERT OR UPDATE OR DELETE ON public.savings_contributions
FOR EACH ROW
EXECUTE FUNCTION public.lock_savings_goal_for_balance_change();

CREATE TRIGGER a_lock_savings_withdrawals_balance
BEFORE INSERT OR UPDATE OR DELETE ON public.savings_withdrawals
FOR EACH ROW
EXECUTE FUNCTION public.lock_savings_goal_for_balance_change();

CREATE FUNCTION public.validate_savings_goal_balance()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    affected_goal_id UUID;
BEGIN
    IF TG_OP = 'DELETE' THEN
        affected_goal_id := OLD.goal_id;
    ELSE
        affected_goal_id := NEW.goal_id;
    END IF;

    IF EXISTS (
        WITH movements AS (
            SELECT
                contribution.effective_date,
                contribution.amount
            FROM public.savings_contributions AS contribution
            WHERE contribution.goal_id = affected_goal_id
              AND contribution.effective_date <= CURRENT_DATE

            UNION ALL

            SELECT
                withdrawal.effective_date,
                -withdrawal.amount
            FROM public.savings_withdrawals AS withdrawal
            WHERE withdrawal.goal_id = affected_goal_id
              AND withdrawal.effective_date <= CURRENT_DATE
        ),
        daily_totals AS (
            SELECT
                effective_date,
                SUM(amount) AS daily_change
            FROM movements
            GROUP BY effective_date
        ),
        running_balances AS (
            SELECT
                SUM(daily_change) OVER (
                    ORDER BY effective_date
                    ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                ) AS available_balance
            FROM daily_totals
        )
        SELECT 1
        FROM running_balances
        WHERE available_balance < 0
    ) THEN
        RAISE EXCEPTION
            'This operation would leave the savings goal with a negative balance.';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.validate_savings_goal_balance()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER validate_savings_contributions_balance
AFTER UPDATE OR DELETE ON public.savings_contributions
FOR EACH ROW
EXECUTE FUNCTION public.validate_savings_goal_balance();

CREATE TRIGGER validate_savings_withdrawals_balance
AFTER INSERT OR UPDATE OR DELETE ON public.savings_withdrawals
FOR EACH ROW
EXECUTE FUNCTION public.validate_savings_goal_balance();

CREATE FUNCTION public.set_savings_withdrawal_context()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_id UUID := auth.uid();
    selected_goal public.savings_goals%ROWTYPE;
BEGIN
    IF caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.created_by IS DISTINCT FROM caller_id THEN
            RAISE EXCEPTION
                'Only the withdrawal creator can correct it.';
        END IF;

        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.goal_id IS DISTINCT FROM OLD.goal_id
           OR NEW.created_by IS DISTINCT FROM OLD.created_by
           OR NEW.couple_space_id IS DISTINCT FROM OLD.couple_space_id
           OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
           OR NEW.financial_transaction_id IS DISTINCT FROM OLD.financial_transaction_id
           OR NEW.investment_id IS DISTINCT FROM OLD.investment_id
           OR NEW.investment_capital_kind IS DISTINCT FROM OLD.investment_capital_kind
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION
                'Withdrawal identity, source, destination and ownership cannot be changed.';
        END IF;
    END IF;

    SELECT *
    INTO selected_goal
    FROM public.savings_goals
    WHERE id = NEW.goal_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The savings goal does not exist.';
    END IF;

    IF public.is_couple_space_member(selected_goal.couple_space_id)
       IS NOT TRUE THEN
        RAISE EXCEPTION
            'You are not authorized to withdraw from this savings goal.';
    END IF;

    IF selected_goal.scope = 'personal'
       AND selected_goal.created_by IS DISTINCT FROM caller_id THEN
        RAISE EXCEPTION
            'Only the owner can withdraw from a personal savings goal.';
    END IF;

    IF selected_goal.status = 'archived' THEN
        RAISE EXCEPTION
            'Reactivate the savings goal before creating or correcting withdrawals.';
    END IF;

    IF NEW.effective_date > CURRENT_DATE THEN
        RAISE EXCEPTION
            'A withdrawal cannot have a future effective date.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.created_by := caller_id;
        NEW.couple_space_id := selected_goal.couple_space_id;
        NEW.currency_code := selected_goal.currency_code;
        NEW.created_at := now();
        NEW.updated_at := now();
    END IF;

    NEW.concept := NULLIF(trim(NEW.concept), '');

    RETURN NEW;
END;
$$;

CREATE TRIGGER set_savings_withdrawals_context
BEFORE INSERT OR UPDATE ON public.savings_withdrawals
FOR EACH ROW
EXECUTE FUNCTION public.set_savings_withdrawal_context();

CREATE TRIGGER set_savings_withdrawals_updated_at
BEFORE UPDATE ON public.savings_withdrawals
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

REVOKE EXECUTE
ON FUNCTION public.set_savings_withdrawal_context()
FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.validate_savings_withdrawal_destination()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    selected_transaction public.financial_transactions%ROWTYPE;
    selected_investment public.financial_investments%ROWTYPE;
    other_funding NUMERIC;
BEGIN
    IF NEW.financial_transaction_id IS NOT NULL THEN
        SELECT *
        INTO selected_transaction
        FROM public.financial_transactions
        WHERE id = NEW.financial_transaction_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'The expense does not exist.';
        END IF;

        IF selected_transaction.transaction_type <> 'expense'
           OR selected_transaction.amount IN ('NaN'::NUMERIC, 'Infinity'::NUMERIC, '-Infinity'::NUMERIC)
           OR selected_transaction.created_by
                IS DISTINCT FROM NEW.created_by
           OR selected_transaction.couple_space_id
                IS DISTINCT FROM NEW.couple_space_id
           OR selected_transaction.currency_code
                IS DISTINCT FROM NEW.currency_code THEN
            RAISE EXCEPTION
                'The destination must be an owned expense in the same couple space and currency.';
        END IF;

        IF NEW.effective_date
           IS DISTINCT FROM selected_transaction.effective_date THEN
            RAISE EXCEPTION
                'The withdrawal must use the expense effective date.';
        END IF;

        SELECT COALESCE(SUM(withdrawal.amount), 0::NUMERIC)
        INTO other_funding
        FROM public.savings_withdrawals AS withdrawal
        WHERE withdrawal.financial_transaction_id =
              NEW.financial_transaction_id
          AND withdrawal.id IS DISTINCT FROM NEW.id;

        IF other_funding + NEW.amount > selected_transaction.amount THEN
            RAISE EXCEPTION
                'Savings funding cannot exceed the expense amount.';
        END IF;

    ELSIF NEW.investment_id IS NOT NULL THEN
        SELECT *
        INTO selected_investment
        FROM public.financial_investments
        WHERE id = NEW.investment_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'The investment does not exist.';
        END IF;

        IF selected_investment.couple_space_id
                IS DISTINCT FROM NEW.couple_space_id
           OR selected_investment.currency_code
                IS DISTINCT FROM NEW.currency_code THEN
            RAISE EXCEPTION
                'The investment must belong to the same couple space and currency.';
        END IF;

        IF selected_investment.scope = 'personal'
           AND selected_investment.created_by
                IS DISTINCT FROM NEW.created_by THEN
            RAISE EXCEPTION
                'Only the owner can fund a personal investment.';
        END IF;

        IF TG_OP = 'INSERT'
           AND selected_investment.status <> 'active' THEN
            RAISE EXCEPTION
                'New funding requires an active investment.';
        END IF;
        IF NEW.effective_date < selected_investment.start_date THEN
            RAISE EXCEPTION 'Investment funding cannot precede its start date.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER validate_savings_withdrawals_destination
BEFORE INSERT OR UPDATE ON public.savings_withdrawals
FOR EACH ROW
EXECUTE FUNCTION public.validate_savings_withdrawal_destination();

REVOKE EXECUTE
ON FUNCTION public.validate_savings_withdrawal_destination()
FROM PUBLIC, anon, authenticated;

-- A visible personal goal still belongs to its owner. Shared funds can be
-- used by either member; corrections belong to the withdrawal's author.
CREATE POLICY "Members can read withdrawals from visible goals"
ON public.savings_withdrawals FOR SELECT TO authenticated
USING (public.is_couple_space_member(couple_space_id)
    AND public.can_view_savings_goal(goal_id));

CREATE POLICY "Members can withdraw as themselves"
ON public.savings_withdrawals FOR INSERT TO authenticated
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
    AND EXISTS (
        SELECT 1 FROM public.savings_goals AS goal
        WHERE goal.id = goal_id
          AND (goal.scope = 'shared' OR goal.created_by = (SELECT auth.uid()))
    )
);

CREATE POLICY "Members can correct their own withdrawals"
ON public.savings_withdrawals FOR UPDATE TO authenticated
USING (created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
    AND public.can_view_savings_goal(goal_id))
WITH CHECK (created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
    AND public.can_view_savings_goal(goal_id));

CREATE POLICY "Members can reverse their own withdrawals"
ON public.savings_withdrawals FOR DELETE TO authenticated
USING (created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
    AND public.can_view_savings_goal(goal_id));

GRANT SELECT, DELETE ON public.savings_withdrawals TO authenticated;
GRANT INSERT (goal_id, amount, effective_date, concept,
    financial_transaction_id, investment_id, investment_capital_kind)
ON public.savings_withdrawals TO authenticated;
GRANT UPDATE (amount, effective_date, concept)
ON public.savings_withdrawals TO authenticated;

-- Guard the other side of the relation too: an expense cannot become income,
-- shrink below its savings funding, or move that funding into the future.
CREATE FUNCTION public.guard_savings_funded_expense()
RETURNS TRIGGER LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    funded_amount NUMERIC;
BEGIN
    SELECT COALESCE(SUM(withdrawal.amount), 0::NUMERIC) INTO funded_amount
    FROM public.savings_withdrawals AS withdrawal
    WHERE withdrawal.financial_transaction_id = OLD.id;

    IF funded_amount = 0 THEN
        IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
    END IF;

    IF auth.uid() IS DISTINCT FROM OLD.created_by
       OR public.is_couple_space_member(OLD.couple_space_id) IS NOT TRUE THEN
        RAISE EXCEPTION 'Only the expense owner can change its savings funding.';
    END IF;

    IF TG_OP = 'DELETE' THEN
        -- Refund the source goals in the same transaction as the deletion.
        DELETE FROM public.savings_withdrawals
        WHERE financial_transaction_id = OLD.id;
        RETURN OLD;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.transaction_type <> 'expense'
       OR NEW.amount IN ('NaN'::NUMERIC, 'Infinity'::NUMERIC, '-Infinity'::NUMERIC)
       OR NEW.amount < funded_amount
       OR NEW.effective_date > CURRENT_DATE THEN
        RAISE EXCEPTION 'The expense must cover its savings funding and cannot be future-dated.';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER guard_savings_funded_expense
BEFORE UPDATE OR DELETE ON public.financial_transactions
FOR EACH ROW EXECUTE FUNCTION public.guard_savings_funded_expense();
REVOKE EXECUTE ON FUNCTION public.guard_savings_funded_expense()
FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.sync_savings_funded_expense_date()
RETURNS TRIGGER LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NEW.effective_date IS DISTINCT FROM OLD.effective_date THEN
        UPDATE public.savings_withdrawals SET effective_date = NEW.effective_date
        WHERE financial_transaction_id = NEW.id;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER sync_savings_funded_expense_date
AFTER UPDATE OF effective_date ON public.financial_transactions
FOR EACH ROW EXECUTE FUNCTION public.sync_savings_funded_expense_date();
REVOKE EXECUTE ON FUNCTION public.sync_savings_funded_expense_date()
FROM PUBLIC, anon, authenticated;

-- Cash already held outside savings. Savings funding is read from withdrawals,
-- never duplicated here. Loan principal lives on financial_investments.
CREATE TABLE public.investment_capital_contributions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    investment_id UUID NOT NULL REFERENCES public.financial_investments(id) ON DELETE RESTRICT,
    couple_space_id UUID NOT NULL REFERENCES public.couple_spaces(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    capital_kind TEXT NOT NULL CHECK (capital_kind IN ('initial', 'additional')),
    amount NUMERIC(18,4) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::NUMERIC),
    currency_code TEXT NOT NULL REFERENCES public.financial_currencies(code) ON DELETE RESTRICT,
    effective_date DATE NOT NULL DEFAULT CURRENT_DATE CHECK (isfinite(effective_date)),
    concept TEXT CHECK (concept IS NULL OR char_length(trim(concept)) BETWEEN 1 AND 180),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.investment_capital_contributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investment_capital_contributions FROM PUBLIC, anon, authenticated;
CREATE INDEX investment_capital_investment_date_idx
ON public.investment_capital_contributions (investment_id, effective_date);

CREATE FUNCTION public.set_investment_capital_context()
RETURNS TRIGGER LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    investment public.financial_investments%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
    IF TG_OP = 'DELETE' THEN
        IF auth.uid() IS DISTINCT FROM OLD.created_by
           OR public.is_couple_space_member(OLD.couple_space_id) IS NOT TRUE THEN
            RAISE EXCEPTION 'Only the capital contribution owner can reverse it.';
        END IF;
        RETURN OLD;
    END IF;

    SELECT * INTO investment FROM public.financial_investments
    WHERE id = NEW.investment_id FOR UPDATE;
    IF NOT FOUND OR public.is_couple_space_member(investment.couple_space_id) IS NOT TRUE
       OR (investment.scope = 'personal' AND investment.created_by IS DISTINCT FROM auth.uid()) THEN
        RAISE EXCEPTION 'You are not authorized to fund this investment.';
    END IF;
    IF NEW.effective_date > CURRENT_DATE THEN
        RAISE EXCEPTION 'Capital cannot be recorded as already invested in the future.';
    END IF;
    IF NEW.effective_date < investment.start_date THEN
        RAISE EXCEPTION 'Investment funding cannot precede its start date.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF investment.status <> 'active' THEN RAISE EXCEPTION 'The investment is closed.'; END IF;
        NEW.created_by := auth.uid();
        NEW.couple_space_id := investment.couple_space_id;
        NEW.currency_code := investment.currency_code;
        NEW.created_at := now();
    ELSE
        IF OLD.created_by IS DISTINCT FROM auth.uid()
           OR NEW.id IS DISTINCT FROM OLD.id
           OR NEW.investment_id IS DISTINCT FROM OLD.investment_id
           OR NEW.created_by IS DISTINCT FROM OLD.created_by
           OR NEW.couple_space_id IS DISTINCT FROM OLD.couple_space_id
           OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
           OR NEW.capital_kind IS DISTINCT FROM OLD.capital_kind
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'Capital contribution identity and ownership cannot be changed.';
        END IF;
    END IF;
    NEW.concept := NULLIF(trim(NEW.concept), '');
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;
CREATE TRIGGER set_investment_capital_context
BEFORE INSERT OR UPDATE OR DELETE ON public.investment_capital_contributions
FOR EACH ROW EXECUTE FUNCTION public.set_investment_capital_context();
REVOKE EXECUTE ON FUNCTION public.set_investment_capital_context()
FROM PUBLIC, anon, authenticated;

CREATE POLICY "Members can read investment capital"
ON public.investment_capital_contributions FOR SELECT TO authenticated
USING (public.is_couple_space_member(couple_space_id));
CREATE POLICY "Members can add their own investment capital"
ON public.investment_capital_contributions FOR INSERT TO authenticated
WITH CHECK (created_by = (SELECT auth.uid()) AND public.is_couple_space_member(couple_space_id));
CREATE POLICY "Members can correct their own investment capital"
ON public.investment_capital_contributions FOR UPDATE TO authenticated
USING (created_by = (SELECT auth.uid()) AND public.is_couple_space_member(couple_space_id))
WITH CHECK (created_by = (SELECT auth.uid()) AND public.is_couple_space_member(couple_space_id));
CREATE POLICY "Members can reverse their own investment capital"
ON public.investment_capital_contributions FOR DELETE TO authenticated
USING (created_by = (SELECT auth.uid()) AND public.is_couple_space_member(couple_space_id));
GRANT SELECT, DELETE ON public.investment_capital_contributions TO authenticated;
GRANT INSERT (investment_id, capital_kind, amount, effective_date, concept)
ON public.investment_capital_contributions TO authenticated;
GRANT UPDATE (amount, effective_date, concept)
ON public.investment_capital_contributions TO authenticated;

ALTER TABLE public.financial_transactions
ADD COLUMN investment_id UUID REFERENCES public.financial_investments(id) ON DELETE RESTRICT,
ADD COLUMN investment_entry_type TEXT,
ADD CONSTRAINT financial_transaction_investment_check CHECK (
    (investment_id IS NULL AND investment_entry_type IS NULL)
    OR (investment_id IS NOT NULL AND investment_entry_type IS NOT NULL
        AND ((investment_entry_type = 'return' AND transaction_type = 'income')
            OR (investment_entry_type IN ('loan_payment', 'cost') AND transaction_type = 'expense')))
);
ALTER TABLE public.recurring_transaction_templates
ADD COLUMN investment_id UUID REFERENCES public.financial_investments(id) ON DELETE RESTRICT,
ADD COLUMN investment_entry_type TEXT,
ADD CONSTRAINT recurring_template_investment_check CHECK (
    (investment_id IS NULL AND investment_entry_type IS NULL)
    OR (investment_id IS NOT NULL AND investment_entry_type IS NOT NULL
        AND ((investment_entry_type = 'return' AND transaction_type = 'income')
            OR (investment_entry_type IN ('loan_payment', 'cost') AND transaction_type = 'expense')))
);
CREATE INDEX financial_transactions_investment_date_idx
ON public.financial_transactions (investment_id, effective_date) WHERE investment_id IS NOT NULL;
CREATE INDEX recurring_templates_investment_idx
ON public.recurring_transaction_templates (investment_id) WHERE investment_id IS NOT NULL;

CREATE FUNCTION public.validate_investment_transaction_link()
RETURNS TRIGGER LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    investment public.financial_investments%ROWTYPE;
    actor_id UUID;
    space_id UUID;
    schedule_start_date DATE;
    historical_correction BOOLEAN := FALSE;
BEGIN
    IF TG_TABLE_NAME = 'financial_transactions' THEN
        actor_id := NEW.created_by;
        space_id := NEW.couple_space_id;
    ELSE
        SELECT schedule.created_by, schedule.couple_space_id, schedule.start_date
        INTO actor_id, space_id, schedule_start_date
        FROM public.recurrence_schedules AS schedule WHERE schedule.id = NEW.schedule_id;
    END IF;

    -- A generated transaction inherits its template link, including cron runs.
    IF TG_TABLE_NAME = 'financial_transactions' THEN
        IF TG_OP = 'INSERT' AND NEW.recurrence_occurrence_id IS NOT NULL THEN
            SELECT template.investment_id, template.investment_entry_type
            INTO NEW.investment_id, NEW.investment_entry_type
            FROM public.recurring_transaction_templates AS template
            JOIN public.recurrence_occurrences AS occurrence ON occurrence.schedule_id = template.schedule_id
            WHERE occurrence.id = NEW.recurrence_occurrence_id;
        END IF;
    END IF;

    IF NEW.investment_id IS NULL THEN RETURN NEW; END IF;
    IF NEW.amount IN ('NaN'::NUMERIC, 'Infinity'::NUMERIC, '-Infinity'::NUMERIC) THEN
        RAISE EXCEPTION 'Investment movements require a positive finite amount.';
    END IF;

    SELECT * INTO investment FROM public.financial_investments
    WHERE id = NEW.investment_id FOR SHARE;
    IF NOT FOUND OR investment.couple_space_id IS DISTINCT FROM space_id
       OR investment.currency_code IS DISTINCT FROM NEW.currency_code
       OR NOT EXISTS (SELECT 1 FROM public.couple_space_memberships
           WHERE user_id = actor_id AND couple_space_id = investment.couple_space_id)
       OR (investment.scope = 'personal' AND investment.created_by IS DISTINCT FROM actor_id) THEN
        RAISE EXCEPTION 'The investment must belong to this member or be shared in the same space and currency.';
    END IF;
    IF TG_OP = 'UPDATE' THEN
        historical_correction := OLD.investment_id = NEW.investment_id
            AND OLD.investment_entry_type = NEW.investment_entry_type;
    END IF;
    IF TG_TABLE_NAME = 'financial_transactions' THEN
        IF NEW.effective_date < investment.start_date THEN
            RAISE EXCEPTION 'An investment movement cannot precede its start date.';
        END IF;
        IF NEW.effective_date > CURRENT_DATE
           AND (investment.status <> 'active'
               OR (NEW.investment_entry_type = 'loan_payment' AND investment.financing_status <> 'open')) THEN
            RAISE EXCEPTION 'Closed investments or financing cannot have future movements.';
        END IF;
    ELSIF schedule_start_date < investment.start_date THEN
        RAISE EXCEPTION 'An investment recurrence cannot precede its start date.';
    END IF;
    IF NOT COALESCE(historical_correction, FALSE) THEN
        IF investment.status <> 'active' THEN RAISE EXCEPTION 'The investment is closed.'; END IF;
        IF NEW.investment_entry_type = 'loan_payment' AND investment.financing_status <> 'open' THEN
            RAISE EXCEPTION 'The investment has no open financing.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER validate_investment_transaction_link
BEFORE INSERT OR UPDATE ON public.financial_transactions
FOR EACH ROW EXECUTE FUNCTION public.validate_investment_transaction_link();
CREATE TRIGGER validate_investment_template_link
BEFORE INSERT OR UPDATE ON public.recurring_transaction_templates
FOR EACH ROW EXECUTE FUNCTION public.validate_investment_transaction_link();
REVOKE EXECUTE ON FUNCTION public.validate_investment_transaction_link()
FROM PUBLIC, anon, authenticated;

-- RPCs below keep a new record and its savings withdrawal atomic.
CREATE FUNCTION public.create_financial_investment(
    p_name TEXT, p_scope TEXT,
    p_start_date DATE DEFAULT CURRENT_DATE, p_description TEXT DEFAULT NULL,
    p_own_amount NUMERIC DEFAULT 0, p_financed_amount NUMERIC DEFAULT 0,
    p_savings_goal_id UUID DEFAULT NULL, p_savings_amount NUMERIC DEFAULT 0
)
RETURNS public.financial_investments
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    investment public.financial_investments%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
    p_own_amount := ROUND(p_own_amount, 4);
    p_financed_amount := ROUND(p_financed_amount, 4);
    p_savings_amount := ROUND(p_savings_amount, 4);
    IF p_own_amount IS NULL OR p_financed_amount IS NULL OR p_savings_amount IS NULL
       OR p_own_amount < 0 OR p_financed_amount < 0 OR p_savings_amount < 0
       OR p_own_amount IN ('NaN'::NUMERIC, 'Infinity'::NUMERIC, '-Infinity'::NUMERIC)
       OR p_financed_amount IN ('NaN'::NUMERIC, 'Infinity'::NUMERIC, '-Infinity'::NUMERIC)
       OR p_savings_amount IN ('NaN'::NUMERIC, 'Infinity'::NUMERIC, '-Infinity'::NUMERIC)
       OR p_own_amount + p_financed_amount + p_savings_amount <= 0 THEN
        RAISE EXCEPTION 'At least one positive finite funding amount is required.';
    END IF;
    IF (p_savings_goal_id IS NULL) IS DISTINCT FROM (p_savings_amount = 0) THEN
        RAISE EXCEPTION 'A savings goal and its positive funding amount must be supplied together.';
    END IF;
    IF p_start_date IS NULL OR NOT isfinite(p_start_date) OR p_start_date > CURRENT_DATE THEN
        RAISE EXCEPTION 'An investment start date on or before today is required.';
    END IF;

    INSERT INTO public.financial_investments (name, scope, start_date, description, financed_amount)
    VALUES (p_name, p_scope, p_start_date, p_description, p_financed_amount)
    RETURNING * INTO investment;
    IF p_own_amount > 0 THEN
        INSERT INTO public.investment_capital_contributions
            (investment_id, capital_kind, amount, effective_date)
        VALUES (investment.id, 'initial', p_own_amount, p_start_date);
    END IF;
    IF p_savings_amount > 0 THEN
        INSERT INTO public.savings_withdrawals
            (goal_id, investment_id, investment_capital_kind, amount, effective_date)
        VALUES (p_savings_goal_id, investment.id, 'initial', p_savings_amount, p_start_date);
    END IF;
    RETURN investment;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_financial_investment(TEXT, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID, NUMERIC)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_financial_investment(TEXT, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID, NUMERIC)
TO authenticated;

CREATE FUNCTION public.create_savings_funded_expense(
    p_goal_id UUID, p_category_id UUID, p_amount NUMERIC, p_savings_amount NUMERIC,
    p_effective_date DATE DEFAULT CURRENT_DATE, p_subcategory_id UUID DEFAULT NULL,
    p_concept TEXT DEFAULT NULL, p_expense_scope TEXT DEFAULT 'personal',
    p_is_small_expense BOOLEAN DEFAULT FALSE,
    p_investment_id UUID DEFAULT NULL, p_investment_entry_type TEXT DEFAULT NULL
)
RETURNS public.financial_transactions
LANGUAGE PLPGSQL SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    expense public.financial_transactions%ROWTYPE;
BEGIN
    INSERT INTO public.financial_transactions (
        transaction_type, category_id, subcategory_id, amount, effective_date,
        concept, expense_scope, is_small_expense, investment_id, investment_entry_type
    ) VALUES (
        'expense', p_category_id, p_subcategory_id, p_amount, p_effective_date,
        p_concept, p_expense_scope, p_is_small_expense, p_investment_id, p_investment_entry_type
    ) RETURNING * INTO expense;
    INSERT INTO public.savings_withdrawals (goal_id, amount, effective_date, financial_transaction_id)
    VALUES (p_goal_id, p_savings_amount, p_effective_date, expense.id);
    RETURN expense;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_savings_funded_expense(UUID, UUID, NUMERIC, NUMERIC, DATE, UUID, TEXT, TEXT, BOOLEAN, UUID, TEXT)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_savings_funded_expense(UUID, UUID, NUMERIC, NUMERIC, DATE, UUID, TEXT, TEXT, BOOLEAN, UUID, TEXT)
TO authenticated;


-- Optional investment arguments preserve existing named-argument calls.
-- Remove old signatures rather than introducing ambiguous RPC overloads.
DROP FUNCTION public.change_recurring_transaction_from(UUID, DATE, TEXT, INTEGER, TEXT, UUID, NUMERIC, DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN);
DROP FUNCTION public.create_recurring_transaction(TEXT, INTEGER, DATE, TEXT, UUID, NUMERIC, DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN);
CREATE FUNCTION public.create_recurring_transaction(
    p_frequency_unit TEXT,
    p_interval_count INTEGER,
    p_start_date DATE,
    p_transaction_type TEXT,
    p_category_id UUID,
    p_amount NUMERIC,
    p_end_date DATE DEFAULT NULL,
    p_week_days SMALLINT[] DEFAULT NULL,
    p_day_of_month SMALLINT DEFAULT NULL,
    p_subcategory_id UUID DEFAULT NULL,
    p_concept TEXT DEFAULT NULL,
    p_expense_scope TEXT DEFAULT NULL,
    p_is_small_expense BOOLEAN DEFAULT FALSE,
    p_investment_id UUID DEFAULT NULL,
    p_investment_entry_type TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    new_schedule_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    INSERT INTO public.recurrence_schedules (
        frequency_unit,
        interval_count,
        week_days,
        day_of_month,
        month_of_year,
        start_date,
        end_date
    )
    VALUES (
        p_frequency_unit,
        p_interval_count,
        CASE
            WHEN p_frequency_unit = 'weekly' THEN p_week_days
            ELSE NULL
        END,
        CASE
            WHEN p_frequency_unit = 'monthly' THEN p_day_of_month
            WHEN p_frequency_unit = 'yearly'
                THEN EXTRACT(DAY FROM p_start_date)::SMALLINT
            ELSE NULL
        END,
        CASE
            WHEN p_frequency_unit = 'yearly'
                THEN EXTRACT(MONTH FROM p_start_date)::SMALLINT
            ELSE NULL
        END,
        p_start_date,
        p_end_date
    )
    RETURNING id INTO new_schedule_id;

    INSERT INTO public.recurring_transaction_templates (
        schedule_id,
        transaction_type,
        category_id,
        subcategory_id,
        amount,
        concept,
        expense_scope,
        is_small_expense,
        investment_id,
        investment_entry_type
    )
    VALUES (
        new_schedule_id,
        p_transaction_type,
        p_category_id,
        p_subcategory_id,
        p_amount,
        p_concept,
        CASE
            WHEN p_transaction_type = 'expense'
                THEN COALESCE(p_expense_scope, 'personal')
            ELSE NULL
        END,
        CASE
            WHEN p_transaction_type = 'expense'
                THEN COALESCE(p_is_small_expense, FALSE)
            ELSE FALSE
        END,
        p_investment_id,
        p_investment_entry_type
    );

    PERFORM public.materialize_recurring_transactions_internal(
        new_schedule_id,
        CURRENT_DATE
    );

    RETURN new_schedule_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_recurring_transaction(TEXT, INTEGER, DATE, TEXT, UUID, NUMERIC, DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_recurring_transaction(TEXT, INTEGER, DATE, TEXT, UUID, NUMERIC, DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN, UUID, TEXT) TO authenticated;

CREATE FUNCTION public.change_recurring_transaction_from(
    p_occurrence_id UUID,
    p_start_date DATE,
    p_frequency_unit TEXT,
    p_interval_count INTEGER,
    p_transaction_type TEXT,
    p_category_id UUID,
    p_amount NUMERIC,
    p_end_date DATE DEFAULT NULL,
    p_week_days SMALLINT[] DEFAULT NULL,
    p_day_of_month SMALLINT DEFAULT NULL,
    p_subcategory_id UUID DEFAULT NULL,
    p_concept TEXT DEFAULT NULL,
    p_expense_scope TEXT DEFAULT NULL,
    p_is_small_expense BOOLEAN DEFAULT FALSE,
    p_investment_id UUID DEFAULT NULL,
    p_investment_entry_type TEXT DEFAULT NULL,
    p_clear_investment BOOLEAN DEFAULT FALSE
)
RETURNS UUID
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    old_schedule_id UUID;
    old_investment_id UUID;
    old_investment_entry_type TEXT;
    old_couple_space_id UUID;
    old_creator_id UUID;
    old_is_active BOOLEAN;
    selected_date DATE;
    previous_date DATE;
    new_schedule_id UUID;
    new_couple_space_id UUID;
    new_creator_id UUID;
    current_month_start DATE := date_trunc('month', CURRENT_DATE::TIMESTAMP)::DATE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF p_occurrence_id IS NULL OR p_start_date IS NULL THEN
        RAISE EXCEPTION 'A selected occurrence and new start date are required.';
    END IF;

    -- Lock the source version before reading its boundary or deleting rows.
    SELECT
        schedule.id,
        schedule.couple_space_id,
        schedule.created_by,
        schedule.is_active,
        occurrence.scheduled_date
    INTO
        old_schedule_id,
        old_couple_space_id,
        old_creator_id,
        old_is_active,
        selected_date
    FROM public.recurrence_occurrences AS occurrence
    JOIN public.recurrence_schedules AS schedule
        ON schedule.id = occurrence.schedule_id
    JOIN public.financial_transactions AS financial_transaction
        ON financial_transaction.recurrence_occurrence_id = occurrence.id
    WHERE occurrence.id = p_occurrence_id
    FOR UPDATE OF schedule;

    IF old_schedule_id IS NULL THEN
        RAISE EXCEPTION 'The selected recurring transaction does not exist.';
    END IF;

    IF old_creator_id IS DISTINCT FROM auth.uid()
       OR NOT public.is_couple_space_member(old_couple_space_id) THEN
        RAISE EXCEPTION 'Only the recurrence owner can change this series.';
    END IF;

    IF NOT old_is_active THEN
        RAISE EXCEPTION 'This recurrence version is already closed.';
    END IF;

    IF selected_date < current_month_start OR p_start_date < current_month_start THEN
        RAISE EXCEPTION 'A series change cannot rewrite an earlier month.';
    END IF;

    SELECT MAX(occurrence.scheduled_date) INTO previous_date
    FROM public.recurrence_occurrences AS occurrence
    WHERE occurrence.schedule_id = old_schedule_id
      AND occurrence.scheduled_date < selected_date;

    IF previous_date IS NOT NULL AND p_start_date <= previous_date THEN
        RAISE EXCEPTION 'The new start date overlaps a preserved occurrence.';
    END IF;

    IF p_end_date IS NOT NULL AND p_end_date < p_start_date THEN
        RAISE EXCEPTION 'The end date cannot be before the new start date.';
    END IF;

    UPDATE public.recurrence_schedules
    SET is_active = FALSE,
        closed_from_date = selected_date,
        closure_reason = 'replaced'
    WHERE id = old_schedule_id;

    -- Delete transactions first because their occurrence FK is RESTRICT.
    -- The occurrence date, not an individually edited effective_date, decides
    -- which records belong to the future portion of the old schedule.
    DELETE FROM public.financial_transactions AS financial_transaction
    USING public.recurrence_occurrences AS occurrence
    WHERE financial_transaction.recurrence_occurrence_id = occurrence.id
      AND occurrence.schedule_id = old_schedule_id
      AND occurrence.scheduled_date >= selected_date;

    DELETE FROM public.recurrence_occurrences AS occurrence
    WHERE occurrence.schedule_id = old_schedule_id
      AND occurrence.scheduled_date >= selected_date;

    SELECT template.investment_id, template.investment_entry_type
    INTO old_investment_id, old_investment_entry_type
    FROM public.recurring_transaction_templates AS template
    WHERE template.schedule_id = old_schedule_id;

    new_schedule_id := public.create_recurring_transaction(
        p_frequency_unit => p_frequency_unit,
        p_interval_count => p_interval_count,
        p_start_date => p_start_date,
        p_transaction_type => p_transaction_type,
        p_category_id => p_category_id,
        p_amount => p_amount,
        p_end_date => p_end_date,
        p_week_days => p_week_days,
        p_day_of_month => p_day_of_month,
        p_subcategory_id => p_subcategory_id,
        p_concept => p_concept,
        p_expense_scope => p_expense_scope,
        p_is_small_expense => p_is_small_expense,
        p_investment_id => CASE WHEN p_clear_investment THEN NULL
            ELSE COALESCE(p_investment_id, old_investment_id) END,
        p_investment_entry_type => CASE WHEN p_clear_investment THEN NULL
            WHEN p_investment_id IS NOT NULL THEN p_investment_entry_type
            ELSE COALESCE(p_investment_entry_type, old_investment_entry_type) END
    );

    SELECT schedule.couple_space_id, schedule.created_by
    INTO new_couple_space_id, new_creator_id
    FROM public.recurrence_schedules AS schedule
    WHERE schedule.id = new_schedule_id;

    IF new_couple_space_id IS DISTINCT FROM old_couple_space_id
       OR new_creator_id IS DISTINCT FROM old_creator_id THEN
        RAISE EXCEPTION 'The successor must keep the same owner and couple space.';
    END IF;

    UPDATE public.recurrence_schedules
    SET previous_schedule_id = old_schedule_id
    WHERE id = new_schedule_id;

    RETURN new_schedule_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.change_recurring_transaction_from(UUID, DATE, TEXT, INTEGER, TEXT, UUID, NUMERIC, DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_recurring_transaction_from(UUID, DATE, TEXT, INTEGER, TEXT, UUID, NUMERIC, DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN, UUID, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.materialize_recurring_transactions_internal(
    p_schedule_id UUID,
    p_as_of_date DATE
)
RETURNS INTEGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    window_start DATE;
    window_end DATE;
    schedule_record public.recurrence_schedules%ROWTYPE;
    template_record public.recurring_transaction_templates%ROWTYPE;
    occurrence_date DATE;
    new_occurrence_id UUID;
    created_count INTEGER := 0;
BEGIN
    IF p_schedule_id IS NULL OR p_as_of_date IS NULL THEN
        RAISE EXCEPTION 'A schedule and reference date are required.';
    END IF;

    SELECT *
    INTO schedule_record
    FROM public.recurrence_schedules
    WHERE id = p_schedule_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The recurrence schedule does not exist.';
    END IF;

    IF NOT schedule_record.is_active THEN
        RETURN 0;
    END IF;

    SELECT *
    INTO template_record
    FROM public.recurring_transaction_templates
    WHERE schedule_id = p_schedule_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The recurring transaction template does not exist.';
    END IF;

    -- A closed target must not interrupt extension of other series.
    IF template_record.investment_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.financial_investments AS investment
        WHERE investment.id = template_record.investment_id AND investment.status = 'active'
          AND (template_record.investment_entry_type <> 'loan_payment' OR investment.financing_status = 'open')
    ) THEN RETURN 0; END IF;

    window_start :=
        date_trunc('month', p_as_of_date::TIMESTAMP)::DATE;

    window_end := (
        date_trunc('month', p_as_of_date::TIMESTAMP)
        + INTERVAL '12 months'
        - INTERVAL '1 day'
    )::DATE;

    FOR occurrence_date IN
        SELECT dates.scheduled_date
        FROM public.get_recurrence_dates(
            p_schedule_id,
            window_start,
            window_end
        ) AS dates
    LOOP
        new_occurrence_id := NULL;

        INSERT INTO public.recurrence_occurrences (
            schedule_id,
            scheduled_date
        )
        VALUES (
            p_schedule_id,
            occurrence_date
        )
        ON CONFLICT (schedule_id, scheduled_date) DO NOTHING
        RETURNING id INTO new_occurrence_id;

        IF new_occurrence_id IS NULL THEN
            CONTINUE;
        END IF;

        INSERT INTO public.financial_transactions (
            recurrence_occurrence_id,
            transaction_type,
            category_id,
            subcategory_id,
            amount,
            effective_date,
            concept,
            expense_scope,
            is_small_expense
        )
        VALUES (
            new_occurrence_id,
            template_record.transaction_type,
            template_record.category_id,
            template_record.subcategory_id,
            template_record.amount,
            occurrence_date,
            template_record.concept,
            template_record.expense_scope,
            template_record.is_small_expense
        );

        created_count := created_count + 1;
    END LOOP;

    RETURN created_count;
END;
$$;

-- Return only the aggregate funding of a visible expense, never its private goal.
CREATE FUNCTION public.get_expense_savings_funding(p_transaction_id UUID)
RETURNS NUMERIC LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT COALESCE(SUM(withdrawal.amount), 0::NUMERIC)
    FROM public.savings_withdrawals AS withdrawal
    JOIN public.financial_transactions AS expense ON expense.id = withdrawal.financial_transaction_id
    WHERE expense.id = p_transaction_id AND auth.uid() IS NOT NULL
      AND public.is_couple_space_member(expense.couple_space_id);
$$;
REVOKE EXECUTE ON FUNCTION public.get_expense_savings_funding(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_expense_savings_funding(UUID) TO authenticated;

CREATE OR REPLACE VIEW public.financial_activity_feed
WITH (security_invoker = true)
AS
SELECT
    'transaction'::TEXT AS entry_type,
    financial_transaction.transaction_type AS movement_type,
    financial_transaction.id,
    financial_transaction.couple_space_id,
    financial_transaction.created_by,
    financial_transaction.amount,
    financial_transaction.currency_code,
    financial_transaction.effective_date,
    financial_transaction.concept,
    financial_transaction.category_id,
    category.name AS category_name,
    financial_transaction.subcategory_id,
    subcategory.name AS subcategory_name,
    financial_transaction.expense_scope,
    financial_transaction.is_small_expense,
    NULL::UUID AS goal_id,
    NULL::TEXT AS goal_name,
    NULL::TEXT AS goal_scope,
    financial_transaction.recurrence_occurrence_id,
    financial_transaction.created_at,
    financial_transaction.updated_at,
    financial_transaction.investment_id,
    financial_transaction.investment_entry_type,
    CASE WHEN financial_transaction.transaction_type = 'expense'
        THEN public.get_expense_savings_funding(financial_transaction.id)
        ELSE 0::NUMERIC END AS savings_funded_amount
FROM public.financial_transactions AS financial_transaction
JOIN public.financial_categories AS category
    ON category.id = financial_transaction.category_id
LEFT JOIN public.financial_subcategories AS subcategory
    ON subcategory.id = financial_transaction.subcategory_id

UNION ALL

SELECT
    'savings_contribution'::TEXT AS entry_type,
    'saving'::TEXT AS movement_type,
    contribution.id,
    contribution.couple_space_id,
    contribution.created_by,
    contribution.amount,
    contribution.currency_code,
    contribution.effective_date,
    contribution.concept,
    NULL::UUID AS category_id,
    NULL::TEXT AS category_name,
    NULL::UUID AS subcategory_id,
    NULL::TEXT AS subcategory_name,
    NULL::TEXT AS expense_scope,
    NULL::BOOLEAN AS is_small_expense,
    goal.id AS goal_id,
    goal.name AS goal_name,
    goal.scope AS goal_scope,
    contribution.recurrence_occurrence_id,
    contribution.created_at,
    contribution.updated_at,
    NULL::UUID AS investment_id,
    NULL::TEXT AS investment_entry_type,
    0::NUMERIC AS savings_funded_amount
FROM public.savings_contributions AS contribution
JOIN public.savings_goals AS goal
    ON goal.id = contribution.goal_id
WHERE contribution.contribution_kind = 'regular';

CREATE OR REPLACE FUNCTION public.get_savings_goals_progress(p_couple_space_id UUID)
RETURNS TABLE (
    goal_id UUID,
    currency_code TEXT,
    target_amount NUMERIC,
    total_saved NUMERIC,
    current_member_contributed NUMERIC,
    partner_contributed NUMERIC,
    remaining_amount NUMERIC,
    percentage_achieved NUMERIC,
    saved_to_date NUMERIC,
    current_member_to_date NUMERIC,
    partner_to_date NUMERIC,
    remaining_to_date NUMERIC,
    percentage_to_date NUMERIC
)
LANGUAGE PLPGSQL
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    caller_id UUID := auth.uid();
BEGIN
    IF caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;
    IF p_couple_space_id IS NULL
       OR public.is_couple_space_member(p_couple_space_id) IS NOT TRUE THEN
        RAISE EXCEPTION 'You are not authorized to view these savings goals.';
    END IF;

    RETURN QUERY
    SELECT goal.id, goal.currency_code, goal.target_amount,
        sums.total - withdrawals.total, sums.mine, sums.partner,
        GREATEST(goal.target_amount - (sums.total - withdrawals.total), 0::NUMERIC),
        ROUND((sums.total - withdrawals.total) * 100 / goal.target_amount, 2),
        sums.to_date - withdrawals.total, sums.mine_to_date, sums.partner_to_date,
        GREATEST(goal.target_amount - (sums.to_date - withdrawals.total), 0::NUMERIC),
        ROUND((sums.to_date - withdrawals.total) * 100 / goal.target_amount, 2)
    FROM public.savings_goals AS goal
    CROSS JOIN LATERAL (
        SELECT
            COALESCE(SUM(contribution.amount), 0::NUMERIC) AS total,
            COALESCE(SUM(contribution.amount) FILTER (WHERE contribution.created_by = caller_id), 0::NUMERIC) AS mine,
            COALESCE(SUM(contribution.amount) FILTER (WHERE contribution.created_by <> caller_id), 0::NUMERIC) AS partner,
            COALESCE(SUM(contribution.amount) FILTER (WHERE contribution.effective_date <= CURRENT_DATE), 0::NUMERIC) AS to_date,
            COALESCE(SUM(contribution.amount) FILTER (WHERE contribution.effective_date <= CURRENT_DATE AND contribution.created_by = caller_id), 0::NUMERIC) AS mine_to_date,
            COALESCE(SUM(contribution.amount) FILTER (WHERE contribution.effective_date <= CURRENT_DATE AND contribution.created_by <> caller_id), 0::NUMERIC) AS partner_to_date
        FROM public.savings_contributions AS contribution
        WHERE contribution.goal_id = goal.id
    ) AS sums
    CROSS JOIN LATERAL (
        SELECT COALESCE(SUM(withdrawal.amount), 0::NUMERIC) AS total
        FROM public.savings_withdrawals AS withdrawal WHERE withdrawal.goal_id = goal.id
    ) AS withdrawals
    WHERE goal.couple_space_id = p_couple_space_id
    ORDER BY goal.created_at DESC, goal.id;
END;
$$;
COMMENT ON FUNCTION public.get_savings_goals_progress(UUID) IS
'Available savings = contributions minus withdrawals. Future contributions are projected only. Per-member contribution fields remain gross historical contributions, not ownership of the remaining shared balance.';

CREATE OR REPLACE FUNCTION public.get_financial_activity_summary(
    p_couple_space_id UUID,
    p_start_date DATE,
    p_end_date DATE,
    p_creator_id UUID DEFAULT NULL,
    p_transaction_type TEXT DEFAULT NULL,
    p_category_ids UUID[] DEFAULT NULL,
    p_subcategory_id UUID DEFAULT NULL,
    p_is_small_expense BOOLEAN DEFAULT NULL
)
RETURNS TABLE (
    income_total NUMERIC,
    expense_total NUMERIC,
    savings_total NUMERIC,
    balance NUMERIC
)
LANGUAGE PLPGSQL
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF p_couple_space_id IS NULL
       OR public.is_couple_space_member(p_couple_space_id) IS NOT TRUE THEN
        RAISE EXCEPTION 'You are not authorized to view this financial summary.';
    END IF;

    IF p_start_date IS NULL OR p_end_date IS NULL THEN
        RAISE EXCEPTION 'A date range is required.';
    END IF;

    IF NOT isfinite(p_start_date) OR NOT isfinite(p_end_date) THEN
        RAISE EXCEPTION 'The date range must be finite.';
    END IF;

    IF p_start_date > p_end_date THEN
        RAISE EXCEPTION 'The start date cannot be after the end date.';
    END IF;

    IF p_transaction_type IS NOT NULL
       AND p_transaction_type NOT IN ('income', 'expense', 'saving') THEN
        RAISE EXCEPTION 'The movement type is not supported.';
    END IF;

    RETURN QUERY
    WITH totals AS (
        SELECT
            COALESCE(
                SUM(activity.amount)
                FILTER (WHERE activity.movement_type = 'income'),
                0::NUMERIC
            ) AS income,
            COALESCE(
                SUM(activity.amount)
                FILTER (WHERE activity.movement_type = 'expense'),
                0::NUMERIC
            ) AS expense,
            COALESCE(
                SUM(activity.amount)
                FILTER (WHERE activity.movement_type = 'saving'),
                0::NUMERIC
            ) AS savings,
            COALESCE(SUM(CASE WHEN activity.entry_type = 'transaction'
                AND activity.movement_type = 'expense'
                THEN public.get_expense_savings_funding(activity.id)
                ELSE 0::NUMERIC END), 0::NUMERIC) AS savings_funding
        FROM public.financial_activity_feed AS activity
        WHERE activity.couple_space_id = p_couple_space_id
          AND activity.effective_date BETWEEN p_start_date AND p_end_date
          AND (
              p_creator_id IS NULL
              OR activity.created_by = p_creator_id
          )
          AND (
              p_transaction_type IS NULL
              OR activity.movement_type = p_transaction_type
          )
          AND (
              p_category_ids IS NULL
              OR cardinality(p_category_ids) = 0
              OR activity.category_id = ANY(p_category_ids)
          )
          AND (
              p_subcategory_id IS NULL
              OR activity.subcategory_id = p_subcategory_id
          )
          AND (
              p_is_small_expense IS NULL
              OR activity.is_small_expense = p_is_small_expense
          )
    )
    SELECT
        totals.income,
        totals.expense,
        totals.savings,
        totals.income - totals.expense - totals.savings + totals.savings_funding
    FROM totals;
END;
$$;
COMMENT ON FUNCTION public.get_financial_activity_summary(UUID, DATE, DATE, UUID, TEXT, UUID[], UUID, BOOLEAN) IS
'Balance = income - expenses - regular savings + savings funding of the filtered expenses. Investment funding creates no monthly expense or balance adjustment. Opening balances and standalone withdrawals are excluded from activity.';

-- Closing financing/investments cancels future generated records, keeping
-- contributions and movements already effective through today as history.
CREATE FUNCTION public.close_investment_recurrences_internal(
    p_investment_id UUID, p_only_loan_payments BOOLEAN
)
RETURNS INTEGER LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    schedule_record RECORD;
    removed_count INTEGER;
    total_removed INTEGER := 0;
BEGIN
    FOR schedule_record IN
        SELECT schedule.id, schedule.start_date
        FROM public.recurrence_schedules AS schedule
        JOIN public.recurring_transaction_templates AS template ON template.schedule_id = schedule.id
        WHERE template.investment_id = p_investment_id AND schedule.is_active
          AND (NOT p_only_loan_payments OR template.investment_entry_type = 'loan_payment')
        ORDER BY schedule.id
        FOR UPDATE OF schedule
    LOOP
        UPDATE public.recurrence_schedules
        SET is_active = FALSE,
            closed_from_date = GREATEST(CURRENT_DATE + 1, schedule_record.start_date),
            closure_reason = 'stopped'
        WHERE id = schedule_record.id;

        DELETE FROM public.financial_transactions AS movement
        USING public.recurrence_occurrences AS occurrence
        WHERE movement.recurrence_occurrence_id = occurrence.id
          AND occurrence.schedule_id = schedule_record.id
          AND movement.effective_date > CURRENT_DATE;
        GET DIAGNOSTICS removed_count = ROW_COUNT;
        total_removed := total_removed + removed_count;

        DELETE FROM public.recurrence_occurrences AS occurrence
        WHERE occurrence.schedule_id = schedule_record.id
          AND occurrence.scheduled_date > CURRENT_DATE
          AND NOT EXISTS (SELECT 1 FROM public.financial_transactions AS movement
              WHERE movement.recurrence_occurrence_id = occurrence.id);
    END LOOP;

    -- One-off future movements are planned entries too. Do not leave them in
    -- a closed investment's projected totals after recurring entries are gone.
    DELETE FROM public.financial_transactions AS movement
    WHERE movement.investment_id = p_investment_id
      AND movement.effective_date > CURRENT_DATE
      AND (NOT p_only_loan_payments OR movement.investment_entry_type = 'loan_payment');
    GET DIAGNOSTICS removed_count = ROW_COUNT;
    RETURN total_removed + removed_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.close_investment_recurrences_internal(UUID, BOOLEAN)
FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.mark_investment_financing_paid(p_investment_id UUID)
RETURNS public.financial_investments
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    investment public.financial_investments%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
    SELECT * INTO investment FROM public.financial_investments
    WHERE id = p_investment_id FOR UPDATE;
    IF NOT FOUND OR public.is_couple_space_member(investment.couple_space_id) IS NOT TRUE
       OR (investment.scope = 'personal' AND investment.created_by IS DISTINCT FROM auth.uid()) THEN
        RAISE EXCEPTION 'You are not authorized to manage this investment.';
    END IF;
    IF investment.status <> 'active' OR investment.financing_status <> 'open' THEN
        RAISE EXCEPTION 'An active investment with open financing is required.';
    END IF;

    PERFORM public.close_investment_recurrences_internal(investment.id, TRUE);
    UPDATE public.financial_investments
    SET financing_status = 'paid', financing_closed_at = now()
    WHERE id = investment.id RETURNING * INTO investment;
    RETURN investment;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.mark_investment_financing_paid(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_investment_financing_paid(UUID) TO authenticated;

CREATE FUNCTION public.close_financial_investment(p_investment_id UUID)
RETURNS public.financial_investments
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    investment public.financial_investments%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
    SELECT * INTO investment FROM public.financial_investments
    WHERE id = p_investment_id FOR UPDATE;
    IF NOT FOUND OR public.is_couple_space_member(investment.couple_space_id) IS NOT TRUE
       OR (investment.scope = 'personal' AND investment.created_by IS DISTINCT FROM auth.uid()) THEN
        RAISE EXCEPTION 'You are not authorized to manage this investment.';
    END IF;
    IF investment.status <> 'active' THEN RAISE EXCEPTION 'The investment is already closed.'; END IF;

    PERFORM public.close_investment_recurrences_internal(investment.id, FALSE);
    UPDATE public.financial_investments SET status = 'closed', closed_at = now()
    WHERE id = investment.id RETURNING * INTO investment;
    RETURN investment;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.close_financial_investment(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_financial_investment(UUID) TO authenticated;

-- The progress RPC aggregates investment funding even when it came from a
-- private goal. It reveals investment totals, not that goal's identity/history.
CREATE FUNCTION public.get_financial_investments_progress(
    p_couple_space_id UUID, p_as_of_date DATE DEFAULT CURRENT_DATE
)
RETURNS TABLE (
    investment_id UUID, currency_code TEXT,
    initial_own_capital NUMERIC, initial_financed_amount NUMERIC,
    initial_investment_amount NUMERIC, additional_capital NUMERIC,
    loan_payments_total NUMERIC, investment_costs_total NUMERIC,
    returns_total NUMERIC, recovery_base NUMERIC,
    recovered_percentage NUMERIC, remaining_to_recover NUMERIC,
    net_result NUMERIC, surplus NUMERIC,
    elapsed_months INTEGER, average_monthly_return_percentage NUMERIC,
    financing_payment_percentage NUMERIC,
    future_returns_recorded NUMERIC, future_payments_recorded NUMERIC
)
LANGUAGE PLPGSQL STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
    IF p_couple_space_id IS NULL OR public.is_couple_space_member(p_couple_space_id) IS NOT TRUE THEN
        RAISE EXCEPTION 'You are not authorized to view these investments.';
    END IF;
    IF p_as_of_date IS NULL OR NOT isfinite(p_as_of_date) OR p_as_of_date > CURRENT_DATE THEN
        RAISE EXCEPTION 'A reference date on or before today is required.';
    END IF;

    RETURN QUERY
    WITH capital AS (
        SELECT contribution.investment_id AS id, contribution.capital_kind,
               contribution.amount, contribution.effective_date
        FROM public.investment_capital_contributions AS contribution
        WHERE contribution.couple_space_id = p_couple_space_id
        UNION ALL
        SELECT withdrawal.investment_id, withdrawal.investment_capital_kind,
               withdrawal.amount, withdrawal.effective_date
        FROM public.savings_withdrawals AS withdrawal
        WHERE withdrawal.couple_space_id = p_couple_space_id AND withdrawal.investment_id IS NOT NULL
    ), calculations AS (
        SELECT investment.id, investment.currency_code, investment.financed_amount,
            funds.initial_own, funds.additional, movements.payments,
            movements.costs, movements.returns, movements.future_returns, movements.future_payments,
            funds.initial_own + investment.financed_amount AS initial_total,
            funds.initial_own + GREATEST(investment.financed_amount, movements.payments)
                + funds.additional + movements.costs AS base,
            GREATEST(1, (EXTRACT(YEAR FROM p_as_of_date)::INTEGER - EXTRACT(YEAR FROM investment.start_date)::INTEGER) * 12
                + EXTRACT(MONTH FROM p_as_of_date)::INTEGER - EXTRACT(MONTH FROM investment.start_date)::INTEGER + 1) AS months
        FROM public.financial_investments AS investment
        CROSS JOIN LATERAL (
            SELECT
                COALESCE(SUM(capital.amount) FILTER (WHERE capital.capital_kind = 'initial'), 0::NUMERIC) AS initial_own,
                COALESCE(SUM(capital.amount) FILTER (WHERE capital.capital_kind = 'additional'), 0::NUMERIC) AS additional
            FROM capital WHERE capital.id = investment.id AND capital.effective_date <= p_as_of_date
        ) AS funds
        CROSS JOIN LATERAL (
            SELECT
                COALESCE(SUM(movement.amount) FILTER (WHERE movement.investment_entry_type = 'loan_payment'
                    AND movement.effective_date <= p_as_of_date), 0::NUMERIC) AS payments,
                COALESCE(SUM(movement.amount) FILTER (WHERE movement.investment_entry_type = 'cost'
                    AND movement.effective_date <= p_as_of_date), 0::NUMERIC) AS costs,
                COALESCE(SUM(movement.amount) FILTER (WHERE movement.investment_entry_type = 'return'
                    AND movement.effective_date <= p_as_of_date), 0::NUMERIC) AS returns,
                COALESCE(SUM(movement.amount) FILTER (WHERE movement.investment_entry_type = 'return'
                    AND movement.effective_date > p_as_of_date), 0::NUMERIC) AS future_returns,
                COALESCE(SUM(movement.amount) FILTER (WHERE movement.investment_entry_type = 'loan_payment'
                    AND movement.effective_date > p_as_of_date), 0::NUMERIC) AS future_payments
            FROM public.financial_transactions AS movement
            WHERE movement.investment_id = investment.id
        ) AS movements
        WHERE investment.couple_space_id = p_couple_space_id AND investment.start_date <= p_as_of_date
    )
    SELECT calculations.id, calculations.currency_code,
        calculations.initial_own, calculations.financed_amount, calculations.initial_total,
        calculations.additional, calculations.payments, calculations.costs, calculations.returns,
        calculations.base,
        ROUND(calculations.returns * 100 / NULLIF(calculations.base, 0), 2),
        GREATEST(calculations.base - calculations.returns, 0::NUMERIC),
        calculations.returns - calculations.base,
        GREATEST(calculations.returns - calculations.base, 0::NUMERIC),
        calculations.months,
        ROUND(calculations.returns * 100 / NULLIF(calculations.initial_total, 0) / calculations.months, 2),
        ROUND(calculations.payments * 100 / NULLIF(calculations.financed_amount, 0), 2),
        calculations.future_returns, calculations.future_payments
    FROM calculations ORDER BY calculations.id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_financial_investments_progress(UUID, DATE)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_financial_investments_progress(UUID, DATE) TO authenticated;

COMMENT ON FUNCTION public.get_financial_investments_progress(UUID, DATE) IS
'Actual totals use effective dates through the reference date. Recovery base = initial own capital + greatest(initial financing, actual financing payments) + additional capital + separate costs. Monthly return is the arithmetic average on initial capital over inclusive calendar months, not annualized return or IRR. Financing payment percentage compares payments with original principal, not amortized debt. Future records are returned separately. A zero basis produces NULL percentages. No debt payoff date is estimated.';

CREATE FUNCTION public.validate_investment_start_date()
RETURNS TRIGGER LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    first_recorded_date DATE;
BEGIN
    IF NEW.start_date > CURRENT_DATE THEN
        RAISE EXCEPTION 'An investment cannot start in the future.';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.start_date IS DISTINCT FROM OLD.start_date THEN
        SELECT MIN(records.effective_date) INTO first_recorded_date
        FROM (
            SELECT contribution.effective_date FROM public.investment_capital_contributions AS contribution
            WHERE contribution.investment_id = NEW.id
            UNION ALL
            SELECT withdrawal.effective_date FROM public.savings_withdrawals AS withdrawal
            WHERE withdrawal.investment_id = NEW.id
            UNION ALL
            SELECT movement.effective_date FROM public.financial_transactions AS movement
            WHERE movement.investment_id = NEW.id
            UNION ALL
            SELECT schedule.start_date FROM public.recurrence_schedules AS schedule
            JOIN public.recurring_transaction_templates AS template ON template.schedule_id = schedule.id
            WHERE template.investment_id = NEW.id
        ) AS records;
        IF first_recorded_date < NEW.start_date THEN
            RAISE EXCEPTION 'The start date cannot move after existing investment records.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER validate_investment_start_date
BEFORE INSERT OR UPDATE OF start_date ON public.financial_investments
FOR EACH ROW EXECUTE FUNCTION public.validate_investment_start_date();
REVOKE EXECUTE ON FUNCTION public.validate_investment_start_date()
FROM PUBLIC, anon, authenticated;

-- Replacing funding and editing the expense must succeed or fail together.
-- This RPC replaces the entire savings allocation with at most one goal;
-- the table itself also permits multiple individually traceable allocations.
CREATE FUNCTION public.update_savings_funded_expense(
    p_transaction_id UUID, p_category_id UUID, p_amount NUMERIC,
    p_effective_date DATE, p_savings_goal_id UUID, p_savings_amount NUMERIC,
    p_subcategory_id UUID DEFAULT NULL, p_concept TEXT DEFAULT NULL,
    p_expense_scope TEXT DEFAULT 'personal', p_is_small_expense BOOLEAN DEFAULT FALSE,
    p_investment_id UUID DEFAULT NULL, p_investment_entry_type TEXT DEFAULT NULL
)
RETURNS public.financial_transactions
LANGUAGE PLPGSQL SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    expense public.financial_transactions%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
    SELECT * INTO expense FROM public.financial_transactions
    WHERE id = p_transaction_id FOR UPDATE;
    IF NOT FOUND OR expense.created_by IS DISTINCT FROM auth.uid()
       OR expense.transaction_type <> 'expense'
       OR public.is_couple_space_member(expense.couple_space_id) IS NOT TRUE THEN
        RAISE EXCEPTION 'Only the expense owner can change its savings funding.';
    END IF;
    IF p_savings_amount IS NULL OR p_savings_amount < 0
       OR p_savings_amount IN ('NaN'::NUMERIC, 'Infinity'::NUMERIC, '-Infinity'::NUMERIC)
       OR (p_savings_goal_id IS NULL) IS DISTINCT FROM (p_savings_amount = 0) THEN
        RAISE EXCEPTION 'Supply a savings goal with a positive amount, or no goal with zero funding.';
    END IF;

    DELETE FROM public.savings_withdrawals WHERE financial_transaction_id = expense.id;
    UPDATE public.financial_transactions
    SET category_id = p_category_id, subcategory_id = p_subcategory_id,
        amount = p_amount, effective_date = p_effective_date,
        concept = p_concept, expense_scope = p_expense_scope,
        is_small_expense = p_is_small_expense,
        investment_id = p_investment_id, investment_entry_type = p_investment_entry_type
    WHERE id = expense.id RETURNING * INTO expense;
    IF p_savings_amount > 0 THEN
        INSERT INTO public.savings_withdrawals (goal_id, amount, effective_date, financial_transaction_id)
        VALUES (p_savings_goal_id, p_savings_amount, p_effective_date, expense.id);
    END IF;
    RETURN expense;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.update_savings_funded_expense(UUID, UUID, NUMERIC, DATE, UUID, NUMERIC, UUID, TEXT, TEXT, BOOLEAN, UUID, TEXT)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_savings_funded_expense(UUID, UUID, NUMERIC, DATE, UUID, NUMERIC, UUID, TEXT, TEXT, BOOLEAN, UUID, TEXT)
TO authenticated;
