CREATE TABLE public.financial_budgets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    couple_space_id UUID NOT NULL REFERENCES public.couple_spaces(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    owner_id UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
    scope TEXT NOT NULL CHECK (scope IN ('personal', 'shared')),
    amount NUMERIC(18,4) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::NUMERIC),
    currency_code TEXT NOT NULL REFERENCES public.financial_currencies(code) ON DELETE RESTRICT,
    category_id UUID REFERENCES public.financial_categories(id) ON DELETE RESTRICT,
    expense_scope_filter TEXT CHECK (expense_scope_filter IN ('personal', 'shared')),
    only_small_expenses BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT financial_budgets_scope_owner_check CHECK (
        (scope = 'personal' AND owner_id IS NOT NULL AND owner_id = created_by)
        OR (scope = 'shared' AND owner_id IS NULL)
    )
);

-- Limits can coexist if their category, expense scope or small-expense filter
-- differs. Only one ACTIVE limit is allowed for each identical combination.
-- NULL expense_scope_filter means all expense scopes; it is normalized here
-- so NULL values cannot bypass duplicate prevention.
CREATE UNIQUE INDEX financial_budgets_personal_general_unique
ON public.financial_budgets (couple_space_id, owner_id, (COALESCE(expense_scope_filter, 'all')), only_small_expenses)
WHERE scope = 'personal' AND category_id IS NULL AND is_active;

CREATE UNIQUE INDEX financial_budgets_personal_category_unique
ON public.financial_budgets (couple_space_id, owner_id, category_id, (COALESCE(expense_scope_filter, 'all')), only_small_expenses)
WHERE scope = 'personal' AND category_id IS NOT NULL AND is_active;

CREATE UNIQUE INDEX financial_budgets_shared_general_unique
ON public.financial_budgets (couple_space_id, (COALESCE(expense_scope_filter, 'all')), only_small_expenses)
WHERE scope = 'shared' AND category_id IS NULL AND is_active;

CREATE UNIQUE INDEX financial_budgets_shared_category_unique
ON public.financial_budgets (couple_space_id, category_id, (COALESCE(expense_scope_filter, 'all')), only_small_expenses)
WHERE scope = 'shared' AND category_id IS NOT NULL AND is_active;

CREATE INDEX financial_budgets_active_space_idx
ON public.financial_budgets (couple_space_id) WHERE is_active;

CREATE FUNCTION public.set_financial_budget_context()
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
        JOIN public.couple_spaces AS space ON space.id = membership.couple_space_id
        WHERE membership.user_id = caller_id;

        IF caller_space_id IS NULL THEN
            RAISE EXCEPTION 'A couple space is required to create budgets.';
        END IF;

        IF NEW.owner_id IS NOT NULL AND NEW.owner_id IS DISTINCT FROM caller_id THEN
            RAISE EXCEPTION 'A personal budget cannot be assigned to another member.';
        END IF;

        NEW.couple_space_id := caller_space_id;
        NEW.currency_code := space_currency;
        NEW.created_by := caller_id;
        NEW.owner_id := CASE WHEN NEW.scope = 'personal' THEN caller_id ELSE NULL END;
        NEW.created_at := now();
        NEW.updated_at := now();
    ELSE
        IF NEW.couple_space_id IS DISTINCT FROM OLD.couple_space_id
           OR NEW.created_by IS DISTINCT FROM OLD.created_by
           OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
           OR NEW.scope IS DISTINCT FROM OLD.scope
           OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
           OR NEW.id IS DISTINCT FROM OLD.id
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'Budget identity, ownership, scope and currency cannot be changed.';
        END IF;
    END IF;

    IF public.is_couple_space_member(NEW.couple_space_id) IS NOT TRUE THEN
        RAISE EXCEPTION 'You are not authorized to manage this couple space budget.';
    END IF;

    IF NEW.scope = 'personal' AND NEW.owner_id IS DISTINCT FROM caller_id THEN
        RAISE EXCEPTION 'Only the personal budget owner can manage it.';
    END IF;

    -- Existing archived categories remain meaningful for historical budgets.
    -- Only a newly chosen category must still be active.
    IF NEW.category_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.financial_categories AS category
            WHERE category.id = NEW.category_id
              AND category.transaction_type = 'expense'
              AND (
                  category.is_active
                  OR (TG_OP = 'UPDATE' AND NEW.category_id IS NOT DISTINCT FROM OLD.category_id)
              )
        ) THEN
            RAISE EXCEPTION 'An active expense category is required.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER set_financial_budgets_context
BEFORE INSERT OR UPDATE ON public.financial_budgets
FOR EACH ROW EXECUTE FUNCTION public.set_financial_budget_context();

CREATE TRIGGER set_financial_budgets_updated_at
BEFORE UPDATE ON public.financial_budgets
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

REVOKE EXECUTE ON FUNCTION public.set_financial_budget_context()
FROM PUBLIC, anon, authenticated;

ALTER TABLE public.financial_budgets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view shared or owned personal budgets"
ON public.financial_budgets FOR SELECT TO authenticated
USING (
    public.is_couple_space_member(couple_space_id)
    AND (scope = 'shared' OR owner_id = (SELECT auth.uid()))
);

COMMENT ON POLICY "Members can view shared or owned personal budgets"
ON public.financial_budgets IS
'Members can read shared budgets and their own personal budgets only. Partner-owned personal budgets remain private, including through the progress RPC, which runs as SECURITY INVOKER.';

CREATE POLICY "Members can create personal or shared budgets"
ON public.financial_budgets FOR INSERT TO authenticated
WITH CHECK (
    public.is_couple_space_member(couple_space_id)
    AND created_by = (SELECT auth.uid())
    AND (
        (scope = 'personal' AND owner_id = (SELECT auth.uid()))
        OR (scope = 'shared' AND owner_id IS NULL)
    )
);

CREATE POLICY "Members can update shared or owned personal budgets"
ON public.financial_budgets FOR UPDATE TO authenticated
USING (
    public.is_couple_space_member(couple_space_id)
    AND (scope = 'shared' OR owner_id = (SELECT auth.uid()))
)
WITH CHECK (
    public.is_couple_space_member(couple_space_id)
    AND (scope = 'shared' OR owner_id = (SELECT auth.uid()))
);

CREATE POLICY "Members can delete shared or owned personal budgets"
ON public.financial_budgets FOR DELETE TO authenticated
USING (
    public.is_couple_space_member(couple_space_id)
    AND (scope = 'shared' OR owner_id = (SELECT auth.uid()))
);

REVOKE ALL ON TABLE public.financial_budgets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.financial_budgets TO authenticated;

COMMENT ON TABLE public.financial_budgets IS
'Standing monthly expense limits, without a configured month. Current settings apply to any queried month. Personal budgets are visible and manageable only by their owner; shared budgets are visible and manageable by either member. Limits can overlap and consumption must not be summed across budgets.';
COMMENT ON COLUMN public.financial_budgets.owner_id IS
'Authenticated creator for personal budgets; NULL for shared budgets. Personal budgets cannot be assigned to the partner.';
COMMENT ON COLUMN public.financial_budgets.scope IS
'Selects whose expenses count: personal means the owner; shared means both members. Use expense_scope_filter separately to select only transactions marked personal or shared.';
COMMENT ON COLUMN public.financial_budgets.expense_scope_filter IS
'NULL counts all expense scopes. personal or shared restricts consumption to transactions with that expense_scope. For a couple limit counting only shared expenses, use scope=shared and expense_scope_filter=shared.';
COMMENT ON COLUMN public.financial_budgets.only_small_expenses IS
'TRUE counts only gasto hormiga expenses. FALSE counts all matching expenses, including small ones. Combines with optional category and expense scope using AND.';
COMMENT ON COLUMN public.financial_budgets.category_id IS
'NULL applies to all expense categories. A category limits consumption to that category; can also be combined with only_small_expenses.';

-- A read-time aggregate keeps totals consistent after any transaction mutation.
-- Match by effective_date (including recorded future occurrences), not created_at.
-- No currency conversion or income transactions are included.
CREATE FUNCTION public.get_monthly_budget_progress(
    p_couple_space_id UUID,
    p_month DATE
)
RETURNS TABLE (
    budget_id UUID,
    couple_space_id UUID,
    created_by UUID,
    owner_id UUID,
    scope TEXT,
    month DATE,
    category_id UUID,
    category_name TEXT,
    expense_scope_filter TEXT,
    only_small_expenses BOOLEAN,
    currency_code TEXT,
    amount NUMERIC,
    consumed_amount NUMERIC,
    current_member_consumed NUMERIC,
    partner_consumed NUMERIC,
    remaining_amount NUMERIC,
    percentage_used NUMERIC,
    budget_status TEXT
)
LANGUAGE PLPGSQL
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    caller_id UUID := auth.uid();
    next_month DATE;
BEGIN
    IF caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF p_couple_space_id IS NULL
       OR public.is_couple_space_member(p_couple_space_id) IS NOT TRUE THEN
        RAISE EXCEPTION 'You are not authorized to view these budgets.';
    END IF;

    IF p_month IS NULL OR NOT isfinite(p_month) OR EXTRACT(DAY FROM p_month) <> 1 THEN
        RAISE EXCEPTION 'The first day of a valid budget month is required.';
    END IF;

    next_month := (p_month + INTERVAL '1 month')::DATE;

    RETURN QUERY
    SELECT
        budget.id, budget.couple_space_id, budget.created_by, budget.owner_id,
        budget.scope, p_month, budget.category_id, category.name,
        budget.expense_scope_filter, budget.only_small_expenses,
        budget.currency_code, budget.amount,
        spending.total, spending.mine, spending.partner,
        budget.amount - spending.total,
        ROUND(spending.total * 100 / budget.amount, 2),
        -- Compare the exact amounts so rounding cannot change the state.
        CASE
            WHEN spending.total > budget.amount THEN 'exceeded'
            WHEN spending.total >= budget.amount * 0.9 THEN 'near_limit'
            WHEN spending.total >= budget.amount * 0.7 THEN 'attention'
            ELSE 'positive'
        END
    FROM public.financial_budgets AS budget
    LEFT JOIN public.financial_categories AS category ON category.id = budget.category_id
    CROSS JOIN LATERAL (
        SELECT
            COALESCE(SUM(movement.amount), 0::NUMERIC) AS total,
            COALESCE(SUM(movement.amount) FILTER (WHERE movement.created_by = caller_id), 0::NUMERIC) AS mine,
            COALESCE(SUM(movement.amount) FILTER (WHERE movement.created_by <> caller_id), 0::NUMERIC) AS partner
        FROM public.financial_transactions AS movement
        WHERE movement.couple_space_id = budget.couple_space_id
          AND movement.transaction_type = 'expense'
          AND movement.currency_code = budget.currency_code
          AND movement.effective_date >= p_month
          AND movement.effective_date < next_month
          AND (budget.category_id IS NULL OR movement.category_id = budget.category_id)
          AND (budget.scope = 'shared' OR movement.created_by = budget.owner_id)
          AND (budget.expense_scope_filter IS NULL OR movement.expense_scope = budget.expense_scope_filter)
          AND (NOT budget.only_small_expenses OR movement.is_small_expense = TRUE)
    ) AS spending
    WHERE budget.couple_space_id = p_couple_space_id
      AND budget.is_active = TRUE
    ORDER BY budget.scope, budget.owner_id NULLS FIRST,
        category.name NULLS FIRST, budget.id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_monthly_budget_progress(UUID, DATE)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_monthly_budget_progress(UUID, DATE)
TO authenticated;

COMMENT ON FUNCTION public.get_monthly_budget_progress(UUID, DATE) IS
'Evaluates current active standing limits against expenses of the requested month under caller RLS. No month is stored on budgets. Category, expense scope and small-expense filters combine with AND. Member columns are relative to auth.uid(). Remaining amount may be negative. States: positive <70%, attention >=70% and <90%, near_limit >=90% and <=100%, exceeded >100%. Future expenses recorded in the selected month count. Overlapping totals must not be summed. Changes to limits also change comparisons for earlier queried months.';
