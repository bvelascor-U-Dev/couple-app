CREATE TABLE public.savings_goals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    couple_space_id UUID NOT NULL REFERENCES public.couple_spaces(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    name TEXT NOT NULL CHECK (CHAR_LENGTH(TRIM(name)) BETWEEN 1 AND 120),
    scope TEXT NOT NULL CHECK (scope IN ('personal', 'shared')),
    visibility TEXT NOT NULL DEFAULT 'couple'
        CHECK (visibility IN ('couple', 'private'))
        CHECK (scope = 'personal' OR visibility = 'couple'),
    target_amount NUMERIC(18,4) NOT NULL CHECK (target_amount > 0 AND target_amount <> 'NaN'::NUMERIC),
    currency_code TEXT NOT NULL REFERENCES public.financial_currencies(code) ON DELETE RESTRICT,
    target_date DATE CHECK (target_date IS NULL OR isfinite(target_date)),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'completed', 'archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION public.set_savings_goal_context()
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
            RAISE EXCEPTION 'A couple space is required to create savings goals.';
        END IF;

        NEW.created_by := caller_id;
        NEW.couple_space_id := caller_space_id;
        NEW.currency_code := space_currency;
        NEW.created_at := now();
        NEW.updated_at := now();
    ELSE
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.created_by IS DISTINCT FROM OLD.created_by
           OR NEW.couple_space_id IS DISTINCT FROM OLD.couple_space_id
           OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
           OR NEW.scope IS DISTINCT FROM OLD.scope
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'Goal identity, ownership, scope and currency cannot be changed.';
        END IF;
    END IF;

    IF public.is_couple_space_member(NEW.couple_space_id) IS NOT TRUE THEN
        RAISE EXCEPTION 'You are not authorized to manage this savings goal.';
    END IF;

    IF NEW.scope = 'personal'
       AND NEW.created_by IS DISTINCT FROM caller_id THEN
        RAISE EXCEPTION 'Only the owner can manage a personal savings goal.';
    END IF;

    NEW.name := trim(NEW.name);

    RETURN NEW;
END;
$$;

CREATE TRIGGER set_savings_goals_context
BEFORE INSERT OR UPDATE ON public.savings_goals
FOR EACH ROW
EXECUTE FUNCTION public.set_savings_goal_context();

CREATE TRIGGER set_savings_goals_updated_at
BEFORE UPDATE ON public.savings_goals
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

REVOKE EXECUTE
ON FUNCTION public.set_savings_goal_context()
FROM PUBLIC, anon, authenticated;

CREATE TABLE public.savings_contributions (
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

    recurrence_occurrence_id UUID UNIQUE
        REFERENCES public.recurrence_occurrences(id)
        ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.recurring_savings_templates (
    schedule_id UUID PRIMARY KEY
        REFERENCES public.recurrence_schedules(id)
        ON DELETE CASCADE,

    goal_id UUID NOT NULL
        REFERENCES public.savings_goals(id)
        ON DELETE RESTRICT,

    amount NUMERIC(18,4) NOT NULL
        CHECK (amount > 0 AND amount <> 'NaN'::NUMERIC),

    currency_code TEXT NOT NULL
        REFERENCES public.financial_currencies(code)
        ON DELETE RESTRICT,

    concept TEXT
        CHECK (
            concept IS NULL
            OR CHAR_LENGTH(TRIM(concept)) BETWEEN 1 AND 180
        ),

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.set_savings_contribution_context()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_id UUID := auth.uid();
    contributor_id UUID;
    selected_goal public.savings_goals%ROWTYPE;
    recurrence_goal_id UUID;
    recurrence_is_active BOOLEAN;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.recurrence_occurrence_id IS NULL THEN
            IF caller_id IS NULL THEN
                RAISE EXCEPTION 'Authentication is required.';
            END IF;

            contributor_id := caller_id;
        ELSE
            SELECT
                schedule.created_by,
                template.goal_id,
                schedule.is_active
            INTO
                contributor_id,
                recurrence_goal_id,
                recurrence_is_active
            FROM public.recurrence_occurrences AS occurrence
            JOIN public.recurrence_schedules AS schedule
                ON schedule.id = occurrence.schedule_id
            JOIN public.recurring_savings_templates AS template
                ON template.schedule_id = schedule.id
            WHERE occurrence.id = NEW.recurrence_occurrence_id
            FOR SHARE OF schedule;

            IF contributor_id IS NULL THEN
                RAISE EXCEPTION 'The occurrence does not belong to a savings recurrence.';
            END IF;

            IF NOT recurrence_is_active THEN
                RAISE EXCEPTION 'The savings recurrence is closed.';
            END IF;

            IF caller_id IS NOT NULL
               AND caller_id IS DISTINCT FROM contributor_id THEN
                RAISE EXCEPTION 'A contribution cannot be created on behalf of another member.';
            END IF;

            IF NEW.goal_id IS DISTINCT FROM recurrence_goal_id THEN
                RAISE EXCEPTION 'The contribution must use the recurrence goal.';
            END IF;
        END IF;

        NEW.created_by := contributor_id;
        NEW.created_at := now();
        NEW.updated_at := now();
    ELSE
        IF caller_id IS NULL THEN
            RAISE EXCEPTION 'Authentication is required.';
        END IF;

        IF OLD.created_by IS DISTINCT FROM caller_id THEN
            RAISE EXCEPTION 'Only the contributor can correct this contribution.';
        END IF;

        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.goal_id IS DISTINCT FROM OLD.goal_id
           OR NEW.created_by IS DISTINCT FROM OLD.created_by
           OR NEW.couple_space_id IS DISTINCT FROM OLD.couple_space_id
           OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
           OR NEW.recurrence_occurrence_id IS DISTINCT FROM OLD.recurrence_occurrence_id
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'Contribution identity, goal, ownership and currency cannot be changed.';
        END IF;

        contributor_id := OLD.created_by;
    END IF;

    SELECT *
    INTO selected_goal
    FROM public.savings_goals
    WHERE id = NEW.goal_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The savings goal does not exist.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.couple_space_memberships AS membership
        WHERE membership.couple_space_id = selected_goal.couple_space_id
          AND membership.user_id = contributor_id
    ) THEN
        RAISE EXCEPTION 'The contributor must belong to the goal couple space.';
    END IF;

    IF selected_goal.scope = 'personal'
       AND selected_goal.created_by IS DISTINCT FROM contributor_id THEN
        RAISE EXCEPTION 'Only the owner can contribute to a personal savings goal.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF selected_goal.status <> 'active' THEN
            RAISE EXCEPTION 'Contributions require an active savings goal.';
        END IF;

        NEW.couple_space_id := selected_goal.couple_space_id;
        NEW.currency_code := selected_goal.currency_code;
    END IF;

    NEW.concept := NULLIF(TRIM(NEW.concept), '');

    RETURN NEW;
END;
$$;

CREATE TRIGGER set_savings_contributions_context
BEFORE INSERT OR UPDATE ON public.savings_contributions
FOR EACH ROW
EXECUTE FUNCTION public.set_savings_contribution_context();

CREATE TRIGGER set_savings_contributions_updated_at
BEFORE UPDATE ON public.savings_contributions
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

REVOKE EXECUTE
ON FUNCTION public.set_savings_contribution_context()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER set_recurring_savings_templates_updated_at
BEFORE UPDATE ON public.recurring_savings_templates
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE FUNCTION public.set_recurring_savings_template_context()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_id UUID := auth.uid();
    selected_schedule public.recurrence_schedules%ROWTYPE;
    selected_goal public.savings_goals%ROWTYPE;
BEGIN
    IF caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    SELECT *
    INTO selected_schedule
    FROM public.recurrence_schedules
    WHERE id = NEW.schedule_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The recurrence schedule does not exist.';
    END IF;

    IF selected_schedule.created_by IS DISTINCT FROM caller_id
       OR public.is_couple_space_member(
           selected_schedule.couple_space_id
       ) IS NOT TRUE THEN
        RAISE EXCEPTION 'Only the recurrence owner can manage its savings template.';
    END IF;

    IF NOT selected_schedule.is_active THEN
        RAISE EXCEPTION 'The recurrence schedule is closed.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.recurring_transaction_templates AS template
        WHERE template.schedule_id = NEW.schedule_id
    ) THEN
        RAISE EXCEPTION 'This schedule already generates income or expense transactions.';
    END IF;

    SELECT *
    INTO selected_goal
    FROM public.savings_goals
    WHERE id = NEW.goal_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The savings goal does not exist.';
    END IF;

    IF selected_goal.couple_space_id
       IS DISTINCT FROM selected_schedule.couple_space_id THEN
        RAISE EXCEPTION 'The goal and schedule must belong to the same couple space.';
    END IF;

    IF selected_goal.scope = 'personal'
       AND selected_goal.created_by
           IS DISTINCT FROM selected_schedule.created_by THEN
        RAISE EXCEPTION 'A recurrence cannot contribute to another member''s personal goal.';
    END IF;

    IF selected_goal.status <> 'active' THEN
        RAISE EXCEPTION 'Recurring contributions require an active savings goal.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.currency_code := selected_goal.currency_code;
        NEW.created_at := now();
        NEW.updated_at := now();
    ELSE
        IF NEW.schedule_id IS DISTINCT FROM OLD.schedule_id
           OR NEW.goal_id IS DISTINCT FROM OLD.goal_id
           OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'Template schedule, goal, currency and creation date cannot be changed.';
        END IF;
    END IF;

    NEW.concept := NULLIF(TRIM(NEW.concept), '');

    RETURN NEW;
END;
$$;

CREATE TRIGGER set_recurring_savings_templates_context
BEFORE INSERT OR UPDATE ON public.recurring_savings_templates
FOR EACH ROW
EXECUTE FUNCTION public.set_recurring_savings_template_context();

REVOKE EXECUTE
ON FUNCTION public.set_recurring_savings_template_context()
FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.guard_transaction_template_schedule()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM 1
    FROM public.recurrence_schedules
    WHERE id = NEW.schedule_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The recurrence schedule does not exist.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.recurring_savings_templates AS template
        WHERE template.schedule_id = NEW.schedule_id
    ) THEN
        RAISE EXCEPTION 'This schedule already generates savings contributions.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER guard_transaction_template_schedule
BEFORE INSERT OR UPDATE ON public.recurring_transaction_templates
FOR EACH ROW
EXECUTE FUNCTION public.guard_transaction_template_schedule();

REVOKE EXECUTE
ON FUNCTION public.guard_transaction_template_schedule()
FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.validate_recurrence_occurrence_target()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    selected_schedule_id UUID;
BEGIN
    IF NEW.recurrence_occurrence_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT occurrence.schedule_id
    INTO selected_schedule_id
    FROM public.recurrence_occurrences AS occurrence
    WHERE occurrence.id = NEW.recurrence_occurrence_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The recurrence occurrence does not exist.';
    END IF;

    -- Mantiene el mismo orden de bloqueo: calendario y luego ocurrencia.
    PERFORM 1
    FROM public.recurrence_schedules
    WHERE id = selected_schedule_id
    FOR SHARE;

    PERFORM 1
    FROM public.recurrence_occurrences
    WHERE id = NEW.recurrence_occurrence_id
      AND schedule_id = selected_schedule_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The recurrence occurrence is no longer available.';
    END IF;

    IF TG_TABLE_NAME = 'financial_transactions' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.recurring_transaction_templates AS template
            WHERE template.schedule_id = selected_schedule_id
        ) THEN
            RAISE EXCEPTION 'This occurrence does not generate income or expense transactions.';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.savings_contributions AS contribution
            WHERE contribution.recurrence_occurrence_id =
                  NEW.recurrence_occurrence_id
        ) THEN
            RAISE EXCEPTION 'This occurrence already has a savings contribution.';
        END IF;

    ELSIF TG_TABLE_NAME = 'savings_contributions' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.recurring_savings_templates AS template
            WHERE template.schedule_id = selected_schedule_id
        ) THEN
            RAISE EXCEPTION 'This occurrence does not generate savings contributions.';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.financial_transactions AS financial_transaction
            WHERE financial_transaction.recurrence_occurrence_id =
                  NEW.recurrence_occurrence_id
        ) THEN
            RAISE EXCEPTION 'This occurrence already has a financial transaction.';
        END IF;
    ELSE
        RAISE EXCEPTION 'Unsupported recurrence target table.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER guard_financial_transaction_occurrence_target
BEFORE INSERT OR UPDATE OF recurrence_occurrence_id
ON public.financial_transactions
FOR EACH ROW
EXECUTE FUNCTION public.validate_recurrence_occurrence_target();

CREATE TRIGGER guard_savings_contribution_occurrence_target
BEFORE INSERT OR UPDATE OF recurrence_occurrence_id
ON public.savings_contributions
FOR EACH ROW
EXECUTE FUNCTION public.validate_recurrence_occurrence_target();

REVOKE EXECUTE
ON FUNCTION public.validate_recurrence_occurrence_target()
FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.materialize_recurring_savings_internal(
    p_schedule_id UUID,
    p_as_of_date DATE
)
RETURNS INTEGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    schedule_record public.recurrence_schedules%ROWTYPE;
    template_record public.recurring_savings_templates%ROWTYPE;
    goal_record public.savings_goals%ROWTYPE;
    window_start DATE;
    window_end DATE;
    occurrence_date DATE;
    new_occurrence_id UUID;
    created_count INTEGER := 0;
BEGIN
    IF p_schedule_id IS NULL OR p_as_of_date IS NULL THEN
        RAISE EXCEPTION 'A schedule and reference date are required.';
    END IF;

    IF NOT isfinite(p_as_of_date) THEN
        RAISE EXCEPTION 'The reference date must be finite.';
    END IF;

    SELECT *
    INTO schedule_record
    FROM public.recurrence_schedules
    WHERE id = p_schedule_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The recurrence schedule does not exist.';
    END IF;

    IF auth.uid() IS NOT NULL
       AND auth.uid() IS DISTINCT FROM schedule_record.created_by THEN
        RAISE EXCEPTION 'Only the recurrence owner can generate its contributions.';
    END IF;

    IF NOT schedule_record.is_active THEN
        RETURN 0;
    END IF;

    SELECT *
    INTO template_record
    FROM public.recurring_savings_templates
    WHERE schedule_id = p_schedule_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The recurring savings template does not exist.';
    END IF;

    SELECT *
    INTO goal_record
    FROM public.savings_goals
    WHERE id = template_record.goal_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The savings goal does not exist.';
    END IF;

    IF goal_record.status <> 'active' THEN
        RETURN 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.couple_space_memberships AS membership
        WHERE membership.couple_space_id = goal_record.couple_space_id
          AND membership.user_id = schedule_record.created_by
    ) THEN
        RETURN 0;
    END IF;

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

        INSERT INTO public.savings_contributions (
            goal_id,
            amount,
            effective_date,
            concept,
            recurrence_occurrence_id
        )
        VALUES (
            template_record.goal_id,
            template_record.amount,
            occurrence_date,
            template_record.concept,
            new_occurrence_id
        );

        created_count := created_count + 1;
    END LOOP;

    RETURN created_count;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.materialize_recurring_savings_internal(UUID, DATE)
FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.can_view_savings_goal(p_goal_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.savings_goals AS goal
        WHERE goal.id = p_goal_id
          AND auth.uid() IS NOT NULL
          AND public.is_couple_space_member(goal.couple_space_id)
          AND (
              goal.created_by = auth.uid()
              OR goal.visibility = 'couple'
          )
    );
$$;

CREATE FUNCTION public.can_view_recurrence_schedule(p_schedule_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.recurrence_schedules AS schedule
        WHERE schedule.id = p_schedule_id
          AND auth.uid() IS NOT NULL
          AND public.is_couple_space_member(schedule.couple_space_id)
          AND NOT EXISTS (
              SELECT 1
              FROM public.recurring_savings_templates AS template
              WHERE template.schedule_id = schedule.id
                AND NOT public.can_view_savings_goal(template.goal_id)
          )
    );
$$;

REVOKE EXECUTE
ON FUNCTION public.can_view_savings_goal(UUID)
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE
ON FUNCTION public.can_view_recurrence_schedule(UUID)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.can_view_savings_goal(UUID)
TO authenticated;

GRANT EXECUTE
ON FUNCTION public.can_view_recurrence_schedule(UUID)
TO authenticated;

ALTER TABLE public.savings_goals
ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view permitted savings goals"
ON public.savings_goals
FOR SELECT
TO authenticated
USING (
    public.can_view_savings_goal(id)
);

CREATE POLICY "Members can create their own savings goals"
ON public.savings_goals
FOR INSERT
TO authenticated
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
);

CREATE POLICY "Owners or shared members can update savings goals"
ON public.savings_goals
FOR UPDATE
TO authenticated
USING (
    public.is_couple_space_member(couple_space_id)
    AND (
        created_by = (SELECT auth.uid())
        OR scope = 'shared'
    )
)
WITH CHECK (
    public.is_couple_space_member(couple_space_id)
    AND (
        created_by = (SELECT auth.uid())
        OR scope = 'shared'
    )
);

CREATE POLICY "Owners or shared members can delete savings goals"
ON public.savings_goals
FOR DELETE
TO authenticated
USING (
    public.is_couple_space_member(couple_space_id)
    AND (
        created_by = (SELECT auth.uid())
        OR scope = 'shared'
    )
);

ALTER TABLE public.savings_contributions
ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view permitted savings contributions"
ON public.savings_contributions
FOR SELECT
TO authenticated
USING (
    public.is_couple_space_member(couple_space_id)
    AND public.can_view_savings_goal(goal_id)
);

CREATE POLICY "Members can create their own manual savings contributions"
ON public.savings_contributions
FOR INSERT
TO authenticated
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND recurrence_occurrence_id IS NULL
    AND public.is_couple_space_member(couple_space_id)
    AND EXISTS (
        SELECT 1
        FROM public.savings_goals AS goal
        WHERE goal.id = savings_contributions.goal_id
          AND goal.couple_space_id = savings_contributions.couple_space_id
          AND goal.status = 'active'
          AND (
              goal.scope = 'shared'
              OR goal.created_by = (SELECT auth.uid())
          )
    )
);

CREATE POLICY "Contributors can update their own savings contributions"
ON public.savings_contributions
FOR UPDATE
TO authenticated
USING (
    created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
    AND public.can_view_savings_goal(goal_id)
)
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
    AND public.can_view_savings_goal(goal_id)
);

CREATE POLICY "Contributors can delete their own savings contributions"
ON public.savings_contributions
FOR DELETE
TO authenticated
USING (
    created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
    AND public.can_view_savings_goal(goal_id)
);

ALTER TABLE public.recurring_savings_templates
ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view permitted recurring savings templates"
ON public.recurring_savings_templates
FOR SELECT
TO authenticated
USING (
    public.can_view_savings_goal(goal_id)
    AND public.can_view_recurrence_schedule(schedule_id)
);

CREATE POLICY "Savings privacy restricts recurrence schedules"
ON public.recurrence_schedules
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (
    public.can_view_recurrence_schedule(id)
);

CREATE POLICY "Savings privacy restricts recurrence occurrences"
ON public.recurrence_occurrences
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (
    public.can_view_recurrence_schedule(schedule_id)
);

REVOKE ALL
ON TABLE
    public.savings_goals,
    public.savings_contributions,
    public.recurring_savings_templates
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.savings_goals
TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.savings_contributions
TO authenticated;

GRANT SELECT
ON TABLE public.recurring_savings_templates
TO authenticated;

CREATE FUNCTION public.create_recurring_savings_contribution(
    p_goal_id UUID,
    p_frequency_unit TEXT,
    p_interval_count INTEGER,
    p_start_date DATE,
    p_amount NUMERIC,
    p_end_date DATE DEFAULT NULL,
    p_week_days SMALLINT[] DEFAULT NULL,
    p_concept TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_id UUID := auth.uid();
    goal_record public.savings_goals%ROWTYPE;
    new_schedule_id UUID;
BEGIN
    IF caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF p_goal_id IS NULL THEN
        RAISE EXCEPTION 'A savings goal is required.';
    END IF;

    IF p_amount IS NULL
       OR p_amount <= 0
       OR p_amount = 'NaN'::NUMERIC THEN
        RAISE EXCEPTION 'A positive contribution amount is required.';
    END IF;

    IF p_frequency_unit IS NULL
       OR p_frequency_unit NOT IN (
           'daily',
           'weekly',
           'semi_monthly',
           'monthly',
           'yearly'
       ) THEN
        RAISE EXCEPTION 'A supported recurrence frequency is required.';
    END IF;

    IF p_interval_count IS NULL OR p_interval_count <= 0 THEN
        RAISE EXCEPTION 'The recurrence interval must be positive.';
    END IF;

    IF p_frequency_unit = 'semi_monthly'
       AND p_interval_count <> 1 THEN
        RAISE EXCEPTION 'Semi-monthly recurrence requires an interval of one.';
    END IF;

    IF p_start_date IS NULL OR NOT isfinite(p_start_date) THEN
        RAISE EXCEPTION 'A finite start date is required.';
    END IF;

    IF p_end_date IS NOT NULL THEN
        IF NOT isfinite(p_end_date) THEN
            RAISE EXCEPTION 'The end date must be finite.';
        END IF;

        IF p_end_date < p_start_date THEN
            RAISE EXCEPTION 'The end date cannot be before the start date.';
        END IF;
    END IF;

    SELECT goal.*
    INTO goal_record
    FROM public.savings_goals AS goal
    WHERE goal.id = p_goal_id
      AND public.can_view_savings_goal(goal.id)
    FOR SHARE OF goal;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The savings goal is unavailable or you are not authorized to access it.';
    END IF;

    IF goal_record.scope = 'personal'
       AND goal_record.created_by IS DISTINCT FROM caller_id THEN
        RAISE EXCEPTION 'Only the owner can contribute to a personal savings goal.';
    END IF;

    IF goal_record.status <> 'active' THEN
        RAISE EXCEPTION 'Recurring contributions require an active savings goal.';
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
            WHEN p_frequency_unit IN ('monthly', 'yearly')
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

    INSERT INTO public.recurring_savings_templates (
        schedule_id,
        goal_id,
        amount,
        concept
    )
    VALUES (
        new_schedule_id,
        p_goal_id,
        p_amount,
        p_concept
    );

    PERFORM public.materialize_recurring_savings_internal(
        new_schedule_id,
        CURRENT_DATE
    );

    RETURN new_schedule_id;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.create_recurring_savings_contribution(
    UUID, TEXT, INTEGER, DATE, NUMERIC,
    DATE, SMALLINT[], TEXT
)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.create_recurring_savings_contribution(
    UUID, TEXT, INTEGER, DATE, NUMERIC,
    DATE, SMALLINT[], TEXT
)
TO authenticated;

CREATE OR REPLACE FUNCTION public.extend_recurring_transactions_internal(
    p_as_of_date DATE
)
RETURNS INTEGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    active_schedule_id UUID;
    window_start DATE;
    window_end DATE;
    total_created INTEGER := 0;
BEGIN
    IF p_as_of_date IS NULL OR NOT isfinite(p_as_of_date) THEN
        RAISE EXCEPTION 'A finite reference date is required.';
    END IF;

    window_start :=
        date_trunc('month', p_as_of_date::TIMESTAMP)::DATE;

    window_end := (
        date_trunc('month', p_as_of_date::TIMESTAMP)
        + INTERVAL '12 months'
        - INTERVAL '1 day'
    )::DATE;

    -- Amplía las recurrencias de ingresos y gastos.
    FOR active_schedule_id IN
        SELECT schedule.id
        FROM public.recurrence_schedules AS schedule
        JOIN public.recurring_transaction_templates AS template
            ON template.schedule_id = schedule.id
        WHERE schedule.is_active = TRUE
          AND schedule.start_date <= window_end
          AND (
              schedule.end_date IS NULL
              OR schedule.end_date >= window_start
          )
        ORDER BY schedule.id
    LOOP
        total_created := total_created
            + public.materialize_recurring_transactions_internal(
                active_schedule_id,
                p_as_of_date
            );
    END LOOP;

    -- Amplía las recurrencias de ahorro de metas activas.
    FOR active_schedule_id IN
        SELECT schedule.id
        FROM public.recurrence_schedules AS schedule
        JOIN public.recurring_savings_templates AS template
            ON template.schedule_id = schedule.id
        JOIN public.savings_goals AS goal
            ON goal.id = template.goal_id
        WHERE schedule.is_active = TRUE
          AND goal.status = 'active'
          AND schedule.start_date <= window_end
          AND (
              schedule.end_date IS NULL
              OR schedule.end_date >= window_start
          )
        ORDER BY schedule.id
    LOOP
        total_created := total_created
            + public.materialize_recurring_savings_internal(
                active_schedule_id,
                p_as_of_date
            );
    END LOOP;

    RETURN total_created;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.extend_recurring_transactions_internal(DATE)
FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.extend_recurring_transactions_internal(DATE)
IS 'Extends income, expense and savings recurrences within a rolling twelve-month window, preserving existing occurrences.';

CREATE INDEX savings_goals_space_created_idx
ON public.savings_goals (
    couple_space_id,
    created_at DESC
);

CREATE INDEX savings_contributions_goal_creator_idx
ON public.savings_contributions (
    goal_id,
    created_by
);

CREATE INDEX savings_contributions_space_date_idx
ON public.savings_contributions (
    couple_space_id,
    effective_date DESC,
    created_at DESC,
    id DESC
);

CREATE INDEX recurring_savings_templates_goal_idx
ON public.recurring_savings_templates (goal_id);

CREATE FUNCTION public.get_savings_goals_progress(
    p_couple_space_id UUID
)
RETURNS TABLE (
    goal_id UUID,
    currency_code TEXT,
    target_amount NUMERIC,
    total_saved NUMERIC,
    current_member_contributed NUMERIC,
    partner_contributed NUMERIC,
    remaining_amount NUMERIC,
    percentage_achieved NUMERIC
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
    SELECT
        goal.id,
        goal.currency_code,
        goal.target_amount,
        contributions.total,
        contributions.mine,
        contributions.partner,
        GREATEST(
            goal.target_amount - contributions.total,
            0::NUMERIC
        ),
        ROUND(
            contributions.total * 100 / goal.target_amount,
            2
        )
    FROM public.savings_goals AS goal
    CROSS JOIN LATERAL (
        SELECT
            COALESCE(
                SUM(contribution.amount),
                0::NUMERIC
            ) AS total,
            COALESCE(
                SUM(contribution.amount)
                FILTER (
                    WHERE contribution.created_by = caller_id
                ),
                0::NUMERIC
            ) AS mine,
            COALESCE(
                SUM(contribution.amount)
                FILTER (
                    WHERE contribution.created_by <> caller_id
                ),
                0::NUMERIC
            ) AS partner
        FROM public.savings_contributions AS contribution
        WHERE contribution.goal_id = goal.id
    ) AS contributions
    WHERE goal.couple_space_id = p_couple_space_id
    ORDER BY goal.created_at DESC, goal.id;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.get_savings_goals_progress(UUID)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.get_savings_goals_progress(UUID)
TO authenticated;

COMMENT ON FUNCTION public.get_savings_goals_progress(UUID)
IS 'Calculates savings progress from all recorded contributions, including future effective dates. Respects caller RLS. Member amounts are relative to auth.uid(). Remaining amount cannot be negative; percentage may exceed 100. Does not change goal status.';

CREATE VIEW public.financial_activity_feed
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
    ON goal.id = contribution.goal_id;

REVOKE ALL
ON TABLE public.financial_activity_feed
FROM PUBLIC, anon, authenticated;

GRANT SELECT
ON TABLE public.financial_activity_feed
TO authenticated;

COMMENT ON VIEW public.financial_activity_feed
IS 'Read-only unified financial activity from income, expense and savings contribution records. Runs with caller permissions and underlying RLS. Savings remain separate from expenses. IDs refer to their source tables; entry_type identifies that source.';

DROP FUNCTION public.get_financial_activity_summary(
    UUID, DATE, DATE, UUID, TEXT, UUID[], UUID, BOOLEAN
);

CREATE FUNCTION public.get_financial_activity_summary(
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
            ) AS savings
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
        totals.income - totals.expense - totals.savings
    FROM totals;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.get_financial_activity_summary(
    UUID, DATE, DATE, UUID, TEXT, UUID[], UUID, BOOLEAN
)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.get_financial_activity_summary(
    UUID, DATE, DATE, UUID, TEXT, UUID[], UUID, BOOLEAN
)
TO authenticated;

COMMENT ON FUNCTION public.get_financial_activity_summary(
    UUID, DATE, DATE, UUID, TEXT, UUID[], UUID, BOOLEAN
)
IS 'Returns filtered income, expense, savings and available balance totals under caller RLS. Balance equals income minus expenses minus savings. Uses effective dates, including recorded future movements within the requested range. Movement types: income, expense, saving. Category, subcategory and small-expense filters exclude savings because those fields do not apply.';

CREATE FUNCTION public.stop_recurring_savings_from(
    p_occurrence_id UUID
)
RETURNS INTEGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_id UUID := auth.uid();
    selected_schedule_id UUID;
    schedule_record public.recurrence_schedules%ROWTYPE;
    selected_date DATE;
    removed_count INTEGER;
    current_month_start DATE :=
        date_trunc('month', CURRENT_DATE::TIMESTAMP)::DATE;
BEGIN
    IF caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF p_occurrence_id IS NULL THEN
        RAISE EXCEPTION 'A selected occurrence is required.';
    END IF;

    SELECT occurrence.schedule_id
    INTO selected_schedule_id
    FROM public.recurrence_occurrences AS occurrence
    JOIN public.recurring_savings_templates AS template
        ON template.schedule_id = occurrence.schedule_id
    JOIN public.savings_contributions AS contribution
        ON contribution.recurrence_occurrence_id = occurrence.id
    WHERE occurrence.id = p_occurrence_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The selected recurring savings contribution does not exist.';
    END IF;

    SELECT schedule.*
    INTO schedule_record
    FROM public.recurrence_schedules AS schedule
    WHERE schedule.id = selected_schedule_id
      AND schedule.created_by = caller_id
      AND public.is_couple_space_member(schedule.couple_space_id)
    FOR UPDATE OF schedule;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only the recurrence owner can stop this series.';
    END IF;

    IF NOT schedule_record.is_active THEN
        RAISE EXCEPTION 'This recurrence version is already closed.';
    END IF;

    -- Comprueba nuevamente la ocurrencia después de bloquear el calendario.
    SELECT occurrence.scheduled_date
    INTO selected_date
    FROM public.recurrence_occurrences AS occurrence
    JOIN public.savings_contributions AS contribution
        ON contribution.recurrence_occurrence_id = occurrence.id
    WHERE occurrence.id = p_occurrence_id
      AND occurrence.schedule_id = selected_schedule_id
      AND contribution.created_by = caller_id
    FOR UPDATE OF occurrence;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The selected savings contribution is no longer available.';
    END IF;

    IF selected_date < current_month_start THEN
        RAISE EXCEPTION 'A series stop cannot rewrite an earlier month.';
    END IF;

    UPDATE public.recurrence_schedules
    SET is_active = FALSE,
        closed_from_date = selected_date,
        closure_reason = 'stopped'
    WHERE id = selected_schedule_id;

    DELETE FROM public.savings_contributions AS contribution
    USING public.recurrence_occurrences AS occurrence
    WHERE contribution.recurrence_occurrence_id = occurrence.id
      AND occurrence.schedule_id = selected_schedule_id
      AND occurrence.scheduled_date >= selected_date;

    GET DIAGNOSTICS removed_count = ROW_COUNT;

    DELETE FROM public.recurrence_occurrences AS occurrence
    WHERE occurrence.schedule_id = selected_schedule_id
      AND occurrence.scheduled_date >= selected_date;

    RETURN removed_count;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.stop_recurring_savings_from(UUID)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.stop_recurring_savings_from(UUID)
TO authenticated;

COMMENT ON FUNCTION public.stop_recurring_savings_from(UUID)
IS 'Atomically stops an owned savings recurrence at the selected scheduled date, removes that occurrence and subsequent contributions, and preserves earlier records. Earlier months cannot be rewritten. Returns the number of removed contributions.';

CREATE FUNCTION public.change_recurring_savings_from(
    p_occurrence_id UUID,
    p_start_date DATE,
    p_frequency_unit TEXT,
    p_interval_count INTEGER,
    p_amount NUMERIC,
    p_end_date DATE DEFAULT NULL,
    p_week_days SMALLINT[] DEFAULT NULL,
    p_concept TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_id UUID := auth.uid();
    old_schedule_id UUID;
    old_schedule public.recurrence_schedules%ROWTYPE;
    new_schedule public.recurrence_schedules%ROWTYPE;
    selected_goal_id UUID;
    selected_date DATE;
    previous_date DATE;
    new_schedule_id UUID;
    current_month_start DATE :=
        date_trunc('month', CURRENT_DATE::TIMESTAMP)::DATE;
BEGIN
    IF caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF p_occurrence_id IS NULL OR p_start_date IS NULL THEN
        RAISE EXCEPTION 'A selected occurrence and new start date are required.';
    END IF;

    IF NOT isfinite(p_start_date) THEN
        RAISE EXCEPTION 'The new start date must be finite.';
    END IF;

    SELECT occurrence.schedule_id
    INTO old_schedule_id
    FROM public.recurrence_occurrences AS occurrence
    JOIN public.recurring_savings_templates AS template
        ON template.schedule_id = occurrence.schedule_id
    JOIN public.savings_contributions AS contribution
        ON contribution.recurrence_occurrence_id = occurrence.id
    WHERE occurrence.id = p_occurrence_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The selected recurring savings contribution does not exist.';
    END IF;

    SELECT schedule.*
    INTO old_schedule
    FROM public.recurrence_schedules AS schedule
    WHERE schedule.id = old_schedule_id
      AND schedule.created_by = caller_id
      AND public.is_couple_space_member(schedule.couple_space_id)
    FOR UPDATE OF schedule;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only the recurrence owner can change this series.';
    END IF;

    IF NOT old_schedule.is_active THEN
        RAISE EXCEPTION 'This recurrence version is already closed.';
    END IF;

    SELECT
        occurrence.scheduled_date,
        template.goal_id
    INTO
        selected_date,
        selected_goal_id
    FROM public.recurrence_occurrences AS occurrence
    JOIN public.recurring_savings_templates AS template
        ON template.schedule_id = occurrence.schedule_id
    JOIN public.savings_contributions AS contribution
        ON contribution.recurrence_occurrence_id = occurrence.id
    WHERE occurrence.id = p_occurrence_id
      AND occurrence.schedule_id = old_schedule_id
      AND contribution.created_by = caller_id
    FOR UPDATE OF occurrence;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The selected savings contribution is no longer available.';
    END IF;

    IF selected_date < current_month_start
       OR p_start_date < current_month_start THEN
        RAISE EXCEPTION 'A series change cannot rewrite an earlier month.';
    END IF;

    SELECT MAX(occurrence.scheduled_date)
    INTO previous_date
    FROM public.recurrence_occurrences AS occurrence
    WHERE occurrence.schedule_id = old_schedule_id
      AND occurrence.scheduled_date < selected_date;

    IF previous_date IS NOT NULL
       AND p_start_date <= previous_date THEN
        RAISE EXCEPTION 'The new start date overlaps a preserved occurrence.';
    END IF;

    UPDATE public.recurrence_schedules
    SET is_active = FALSE,
        closed_from_date = selected_date,
        closure_reason = 'replaced'
    WHERE id = old_schedule_id;

    DELETE FROM public.savings_contributions AS contribution
    USING public.recurrence_occurrences AS occurrence
    WHERE contribution.recurrence_occurrence_id = occurrence.id
      AND occurrence.schedule_id = old_schedule_id
      AND occurrence.scheduled_date >= selected_date;

    DELETE FROM public.recurrence_occurrences AS occurrence
    WHERE occurrence.schedule_id = old_schedule_id
      AND occurrence.scheduled_date >= selected_date;

    new_schedule_id := public.create_recurring_savings_contribution(
        p_goal_id => selected_goal_id,
        p_frequency_unit => p_frequency_unit,
        p_interval_count => p_interval_count,
        p_start_date => p_start_date,
        p_amount => p_amount,
        p_end_date => p_end_date,
        p_week_days => p_week_days,
        p_concept => p_concept
    );

    SELECT schedule.*
    INTO new_schedule
    FROM public.recurrence_schedules AS schedule
    WHERE schedule.id = new_schedule_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The successor schedule was not created.';
    END IF;

    IF new_schedule.couple_space_id
           IS DISTINCT FROM old_schedule.couple_space_id
       OR new_schedule.created_by
           IS DISTINCT FROM old_schedule.created_by THEN
        RAISE EXCEPTION 'The successor must keep the same owner and couple space.';
    END IF;

    UPDATE public.recurrence_schedules
    SET previous_schedule_id = old_schedule_id
    WHERE id = new_schedule_id;

    RETURN new_schedule_id;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.change_recurring_savings_from(
    UUID, DATE, TEXT, INTEGER, NUMERIC, DATE, SMALLINT[], TEXT
)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.change_recurring_savings_from(
    UUID, DATE, TEXT, INTEGER, NUMERIC, DATE, SMALLINT[], TEXT
)
TO authenticated;

COMMENT ON FUNCTION public.change_recurring_savings_from(
    UUID, DATE, TEXT, INTEGER, NUMERIC, DATE, SMALLINT[], TEXT
)
IS 'Atomically replaces an owned savings recurrence from the selected scheduled date. Preserves earlier occurrences, replaces selected and subsequent contributions including individual exceptions, and creates a linked successor for the same goal, owner and couple space. Earlier months cannot be rewritten.';