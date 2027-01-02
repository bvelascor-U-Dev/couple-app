ALTER TABLE public.savings_contributions
ADD COLUMN contribution_kind TEXT NOT NULL DEFAULT 'regular',
ADD CONSTRAINT savings_contributions_kind_check
    CHECK (
        contribution_kind IN ('regular', 'opening_balance')
    ),
ADD CONSTRAINT savings_opening_balance_not_recurring_check
    CHECK (
        contribution_kind <> 'opening_balance'
        OR recurrence_occurrence_id IS NULL
    );

CREATE UNIQUE INDEX savings_opening_balance_goal_member_unique
ON public.savings_contributions (goal_id, created_by)
WHERE contribution_kind = 'opening_balance';

CREATE FUNCTION public.validate_savings_contribution_kind()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.contribution_kind IS DISTINCT FROM OLD.contribution_kind THEN
            RAISE EXCEPTION
                'The contribution kind cannot be changed.';
        END IF;
    END IF;

    IF NEW.contribution_kind = 'opening_balance'
       AND NEW.effective_date > CURRENT_DATE THEN
        RAISE EXCEPTION
            'An opening balance cannot have a future effective date.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER validate_savings_contributions_kind
BEFORE INSERT OR UPDATE ON public.savings_contributions
FOR EACH ROW
EXECUTE FUNCTION public.validate_savings_contribution_kind();

REVOKE EXECUTE
ON FUNCTION public.validate_savings_contribution_kind()
FROM PUBLIC, anon, authenticated;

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
    financial_transaction.updated_at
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
    contribution.updated_at
FROM public.savings_contributions AS contribution
JOIN public.savings_goals AS goal
    ON goal.id = contribution.goal_id
WHERE contribution.contribution_kind = 'regular';

COMMENT ON VIEW public.financial_activity_feed IS
'Unified financial activity under caller RLS. Includes income, expenses and regular savings contributions. Opening balances are excluded from activity and monthly cash-flow totals.';

CREATE FUNCTION public.create_savings_goal(
    p_name TEXT,
    p_scope TEXT,
    p_target_amount NUMERIC,
    p_visibility TEXT DEFAULT 'couple',
    p_target_date DATE DEFAULT NULL,
    p_opening_amount NUMERIC DEFAULT 0,
    p_opening_date DATE DEFAULT CURRENT_DATE
)
RETURNS public.savings_goals
LANGUAGE PLPGSQL
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    created_goal public.savings_goals%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF p_opening_amount IS NULL
       OR p_opening_amount < 0
       OR p_opening_amount IN (
           'NaN'::NUMERIC,
           'Infinity'::NUMERIC,
           '-Infinity'::NUMERIC
       ) THEN
        RAISE EXCEPTION
            'The opening amount must be a non-negative finite number.';
    END IF;

    IF p_opening_amount > 0 THEN
        IF p_opening_date IS NULL
           OR NOT isfinite(p_opening_date)
           OR p_opening_date > CURRENT_DATE THEN
            RAISE EXCEPTION
                'A valid opening date on or before today is required.';
        END IF;
    END IF;

    INSERT INTO public.savings_goals (
        name,
        scope,
        visibility,
        target_amount,
        target_date
    )
    VALUES (
        p_name,
        p_scope,
        p_visibility,
        p_target_amount,
        p_target_date
    )
    RETURNING * INTO created_goal;

    IF p_opening_amount > 0 THEN
        INSERT INTO public.savings_contributions (
            goal_id,
            amount,
            effective_date,
            concept,
            contribution_kind
        )
        VALUES (
            created_goal.id,
            p_opening_amount,
            p_opening_date,
            'Saldo inicial',
            'opening_balance'
        );
    END IF;

    RETURN created_goal;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.create_savings_goal(
    TEXT, TEXT, NUMERIC, TEXT, DATE, NUMERIC, DATE
)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.create_savings_goal(
    TEXT, TEXT, NUMERIC, TEXT, DATE, NUMERIC, DATE
)
TO authenticated;