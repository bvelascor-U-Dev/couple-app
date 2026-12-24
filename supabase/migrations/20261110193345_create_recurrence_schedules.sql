CREATE TABLE public.recurrence_schedules(
    id UUID PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
    couple_space_id UUID NOT NULL REFERENCES public.couple_spaces(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    frequency_unit TEXT NOT NULL CHECK (frequency_unit IN ('daily', 'weekly','semi_monthly','monthly','yearly')),
    interval_count INTEGER NOT NULL CHECK(interval_count > 0),
    week_days SMALLINT[] ,
    day_of_month SMALLINT,
    month_of_year SMALLINT,
    start_date DATE NOT NULL,
    end_date DATE CHECK(end_date IS NULL OR end_date >= start_date),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW (),

    CONSTRAINT recurrence_day_of_month_check
        CHECK (day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31),

    CONSTRAINT recurrence_month_of_year_check
        CHECK (month_of_year IS NULL OR month_of_year BETWEEN 1 AND 12),

    CONSTRAINT recurrence_week_days_check
        CHECK (
            week_days IS NULL
            OR (
                CARDINALITY(week_days) BETWEEN 1 AND 7
                AND week_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::SMALLINT[]
                AND ARRAY_POSITION(week_days, NULL) IS NULL
            )
        ),
    CONSTRAINT recurrence_frequency_fields_check
        CHECK(
           (
                frequency_unit = 'daily'
                AND week_days IS NULL
                AND day_of_month IS NULL
                AND month_of_year IS NULL
            )
            OR
            (
                frequency_unit = 'weekly'
                AND week_days IS NOT NULL
                AND day_of_month IS NULL
                AND month_of_year IS NULL
            ) 
            OR (
                frequency_unit = 'semi_monthly'
                AND interval_count = 1
                AND week_days IS NULL
                AND day_of_month IS NULL
                AND month_of_year IS NULL
            )
            OR (
                frequency_unit = 'monthly'
                AND week_days IS NULL
                AND day_of_month IS NOT NULL
                AND month_of_year IS NULL
            )
            OR (
                frequency_unit = 'yearly'
                AND week_days IS NULL
                AND day_of_month IS NOT NULL
                AND month_of_year IS NOT NULL
                AND month_of_year = EXTRACT(MONTH FROM start_date)::SMALLINT
                AND day_of_month = EXTRACT(DAY FROM start_date)::SMALLINT
            )
        )
);

CREATE FUNCTION public.set_recurrence_schedule_context()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    authenticated_couple_space_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        SELECT membership.couple_space_id
        INTO authenticated_couple_space_id
        FROM public.couple_space_memberships AS membership
        WHERE membership.user_id = auth.uid();

        IF authenticated_couple_space_id IS NULL THEN
            RAISE EXCEPTION 'A couple space is required to create recurrence schedules.';
        END IF;

        NEW.couple_space_id := authenticated_couple_space_id;
        NEW.created_by := auth.uid();
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.couple_space_id IS DISTINCT FROM OLD.couple_space_id THEN
            RAISE EXCEPTION 'The couple space cannot be changed.';
        END IF;

        IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
            RAISE EXCEPTION 'The recurrence schedule creator cannot be changed.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER set_recurrence_schedules_context
BEFORE INSERT OR UPDATE ON public.recurrence_schedules
FOR EACH ROW
EXECUTE FUNCTION public.set_recurrence_schedule_context();

CREATE TRIGGER set_recurrence_schedules_updated_at
BEFORE UPDATE ON public.recurrence_schedules
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.recurring_transaction_templates (
    schedule_id UUID PRIMARY KEY
        REFERENCES public.recurrence_schedules(id)
        ON DELETE CASCADE,

    transaction_type TEXT NOT NULL
        CHECK (transaction_type IN ('income', 'expense')),

    category_id UUID NOT NULL
        REFERENCES public.financial_categories(id)
        ON DELETE RESTRICT,

    subcategory_id UUID
        REFERENCES public.financial_subcategories(id)
        ON DELETE RESTRICT,

    amount NUMERIC(18,4) NOT NULL
        CHECK (amount > 0),

    currency_code TEXT NOT NULL
        REFERENCES public.financial_currencies(code)
        ON DELETE RESTRICT,

    concept TEXT,
    expense_scope TEXT,
    is_small_expense BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT recurring_templates_expense_scope_check CHECK (
        (
            transaction_type = 'income'
            AND expense_scope IS NULL
        )
        OR
        (
            transaction_type = 'expense'
            AND expense_scope IS NOT NULL
            AND expense_scope IN ('personal', 'shared')
        )
    ),

    CONSTRAINT recurring_templates_small_expense_check CHECK (
        transaction_type = 'expense'
        OR is_small_expense = FALSE
    )
);

CREATE TRIGGER set_recurring_transaction_templates_updated_at
BEFORE UPDATE ON public.recurring_transaction_templates
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER validate_recurring_templates_classification
BEFORE INSERT OR UPDATE ON public.recurring_transaction_templates
FOR EACH ROW
EXECUTE FUNCTION public.validate_financial_transaction_classification();

CREATE FUNCTION public.validate_recurring_template_subclassification()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    selected_schedule_couple_space_id UUID;
    selected_subcategory_category_id UUID;
    selected_subcategory_couple_space_id UUID;
BEGIN
    IF NEW.subcategory_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT schedule.couple_space_id
    INTO selected_schedule_couple_space_id
    FROM public.recurrence_schedules AS schedule
    WHERE schedule.id = NEW.schedule_id;

    IF selected_schedule_couple_space_id IS NULL THEN
        RAISE EXCEPTION 'The recurrence schedule does not exist.';
    END IF;

    SELECT
        subcategory.category_id,
        subcategory.couple_space_id
    INTO
        selected_subcategory_category_id,
        selected_subcategory_couple_space_id
    FROM public.financial_subcategories AS subcategory
    WHERE subcategory.id = NEW.subcategory_id
      AND subcategory.is_active = TRUE;

    IF selected_subcategory_category_id IS NULL THEN
        RAISE EXCEPTION 'The selected subcategory does not exist or is inactive.';
    END IF;

    IF selected_subcategory_category_id IS DISTINCT FROM NEW.category_id THEN
        RAISE EXCEPTION 'The selected subcategory does not belong to the selected category.';
    END IF;

    IF selected_subcategory_couple_space_id IS NOT NULL
       AND selected_subcategory_couple_space_id
           IS DISTINCT FROM selected_schedule_couple_space_id THEN
        RAISE EXCEPTION 'The selected subcategory does not belong to this couple space.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER validate_recurring_templates_subclassification
BEFORE INSERT OR UPDATE ON public.recurring_transaction_templates
FOR EACH ROW
EXECUTE FUNCTION public.validate_recurring_template_subclassification();

CREATE FUNCTION public.set_recurring_transaction_template_context()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    schedule_creator_id UUID;
    schedule_currency_code TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.schedule_id IS DISTINCT FROM OLD.schedule_id THEN
        RAISE EXCEPTION 'The recurrence schedule cannot be changed.';
    END IF;

    SELECT
        schedule.created_by,
        space.currency_code
    INTO
        schedule_creator_id,
        schedule_currency_code
    FROM public.recurrence_schedules AS schedule
    JOIN public.couple_spaces AS space
        ON space.id = schedule.couple_space_id
    WHERE schedule.id = NEW.schedule_id;

    IF schedule_creator_id IS NULL THEN
        RAISE EXCEPTION 'The recurrence schedule does not exist.';
    END IF;

    IF schedule_creator_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Only the recurrence creator can manage its template.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.currency_code := schedule_currency_code;
    ELSE
        IF NEW.currency_code IS DISTINCT FROM OLD.currency_code THEN
            RAISE EXCEPTION 'The template currency cannot be changed.';
        END IF;
    END IF;

    NEW.concept := NULLIF(TRIM(NEW.concept), '');

    RETURN NEW;
END;
$$;

CREATE TRIGGER set_recurring_transaction_templates_context
BEFORE INSERT OR UPDATE ON public.recurring_transaction_templates
FOR EACH ROW
EXECUTE FUNCTION public.set_recurring_transaction_template_context();

CREATE TABLE public.recurrence_occurrences (
    id UUID PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
    schedule_id UUID NOT NULL
        REFERENCES public.recurrence_schedules(id)
        ON DELETE RESTRICT,
    scheduled_date DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT recurrence_occurrences_schedule_date_key
        UNIQUE (schedule_id, scheduled_date)
);

-- 1. Calendarios
ALTER TABLE public.recurrence_schedules
ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view recurrence schedules"
ON public.recurrence_schedules
FOR SELECT
TO authenticated
USING (
    public.is_couple_space_member(couple_space_id)
);

CREATE POLICY "Members can create their own recurrence schedules"
ON public.recurrence_schedules
FOR INSERT
TO authenticated
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
);

CREATE POLICY "Creators can update their recurrence schedules"
ON public.recurrence_schedules
FOR UPDATE
TO authenticated
USING (
    created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
)
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND public.is_couple_space_member(couple_space_id)
);

-- 2. Plantillas de ingresos y gastos
ALTER TABLE public.recurring_transaction_templates
ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view recurring transaction templates"
ON public.recurring_transaction_templates
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.recurrence_schedules AS schedule
        WHERE schedule.id = schedule_id
          AND public.is_couple_space_member(schedule.couple_space_id)
    )
);

CREATE POLICY "Creators can create recurring transaction templates"
ON public.recurring_transaction_templates
FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.recurrence_schedules AS schedule
        WHERE schedule.id = schedule_id
          AND schedule.created_by = (SELECT auth.uid())
          AND public.is_couple_space_member(schedule.couple_space_id)
    )
);

CREATE POLICY "Creators can update recurring transaction templates"
ON public.recurring_transaction_templates
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.recurrence_schedules AS schedule
        WHERE schedule.id = schedule_id
          AND schedule.created_by = (SELECT auth.uid())
          AND public.is_couple_space_member(schedule.couple_space_id)
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.recurrence_schedules AS schedule
        WHERE schedule.id = schedule_id
          AND schedule.created_by = (SELECT auth.uid())
          AND public.is_couple_space_member(schedule.couple_space_id)
    )
);

-- 3. Ocurrencias
ALTER TABLE public.recurrence_occurrences
ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view recurrence occurrences"
ON public.recurrence_occurrences
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.recurrence_schedules AS schedule
        WHERE schedule.id = schedule_id
          AND public.is_couple_space_member(schedule.couple_space_id)
    )
);

CREATE INDEX recurrence_schedules_active_space_start_idx
ON public.recurrence_schedules (couple_space_id, start_date)
WHERE is_active = TRUE;

CREATE FUNCTION public.get_recurrence_dates(p_schedule_id UUID, p_window_start DATE,p_window_end DATE)
RETURNS TABLE(scheduled_date DATE)
LANGUAGE PLPGSQL
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
    IF p_window_start IS NULL
       OR p_window_end IS NULL
       OR p_window_start > p_window_end THEN
        RAISE EXCEPTION 'A valid date window is required.';
    END IF;

    RETURN QUERY
    SELECT candidate.day::DATE
    FROM public.recurrence_schedules AS schedule
    CROSS JOIN LATERAL generate_series(
        GREATEST(schedule.start_date, p_window_start)::TIMESTAMP,
        LEAST(COALESCE(schedule.end_date, p_window_end), p_window_end)::TIMESTAMP,
        INTERVAL '1 day'
    ) AS candidate(day)
    WHERE schedule.id = p_schedule_id
      AND schedule.is_active = TRUE
      AND (
        (
            schedule.frequency_unit = 'daily'
            AND (candidate.day::DATE - schedule.start_date)
                % schedule.interval_count = 0
        )
        OR
        (
           schedule.frequency_unit = 'weekly'
            AND EXTRACT(ISODOW FROM candidate.day)::SMALLINT
                = ANY(schedule.week_days)
            AND (
                (
                    date_trunc('week', candidate.day)::DATE
                    - date_trunc('week', schedule.start_date::TIMESTAMP)::DATE
                ) / 7
            ) % schedule.interval_count = 0
        )
        OR
        (
            schedule.frequency_unit = 'semi_monthly'
            AND (
                EXTRACT(DAY FROM candidate.day) = 15
                OR candidate.day::DATE = (
                    date_trunc('month', candidate.day)
                    + INTERVAL '1 month'
                    - INTERVAL '1 day'
                )::DATE
            )
        )
        OR
        (
            schedule.frequency_unit = 'monthly'

            -- Cuántos meses han pasado desde el mes inicial
            AND (
                (
                    (EXTRACT(YEAR FROM candidate.day)::INT
                    - EXTRACT(YEAR FROM schedule.start_date)::INT) * 12
                    + EXTRACT(MONTH FROM candidate.day)::INT
                    - EXTRACT(MONTH FROM schedule.start_date)::INT
                ) % schedule.interval_count
            ) = 0

            -- Día elegido, o último día si ese mes es más corto
            AND EXTRACT(DAY FROM candidate.day)::INT = LEAST(
                schedule.day_of_month::INT,
                EXTRACT(DAY FROM (
                    date_trunc('month', candidate.day)
                    + INTERVAL '1 month'
                    - INTERVAL '1 day'
                ))::INT
            )
        )
        OR
        (
            schedule.frequency_unit = 'yearly'

            -- Cada interval_count años desde el año inicial
            AND (
                EXTRACT(YEAR FROM candidate.day)::INT
                - EXTRACT(YEAR FROM schedule.start_date)::INT
            ) % schedule.interval_count = 0

            -- Solo el mes configurado
            AND EXTRACT(MONTH FROM candidate.day)::INT
                = schedule.month_of_year::INT

            -- Día configurado, limitado al último día del mes
            AND EXTRACT(DAY FROM candidate.day)::INT = LEAST(
                schedule.day_of_month::INT,
                EXTRACT(DAY FROM (
                    date_trunc('month', candidate.day)
                    + INTERVAL '1 month'
                    - INTERVAL '1 day'
                ))::INT
            )
        )
      )
    ORDER BY candidate.day;
END;
$$;

ALTER TABLE public.financial_transactions
ADD COLUMN recurrence_occurrence_id UUID UNIQUE
    REFERENCES public.recurrence_occurrences(id)
    ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION public.set_financial_transaction_context()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    authenticated_couple_space_id UUID;
    authenticated_currency_code TEXT;
    recurrence_creator_id UUID;
    recurrence_couple_space_id UUID;
    recurrence_currency_code TEXT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.recurrence_occurrence_id IS NULL THEN
            -- Movimiento manual: toma el contexto del usuario autenticado.
            IF auth.uid() IS NULL THEN
                RAISE EXCEPTION 'Authentication is required.';
            END IF;

            SELECT
                membership.couple_space_id,
                space.currency_code
            INTO
                authenticated_couple_space_id,
                authenticated_currency_code
            FROM public.couple_space_memberships AS membership
            JOIN public.couple_spaces AS space
                ON space.id = membership.couple_space_id
            WHERE membership.user_id = auth.uid();

            IF authenticated_couple_space_id IS NULL THEN
                RAISE EXCEPTION 'A couple space is required to create financial transactions.';
            END IF;

            NEW.couple_space_id := authenticated_couple_space_id;
            NEW.created_by := auth.uid();
            NEW.currency_code := authenticated_currency_code;
        ELSE
            -- Movimiento recurrente: toma el contexto del calendario.
            SELECT
                schedule.created_by,
                schedule.couple_space_id,
                space.currency_code
            INTO
                recurrence_creator_id,
                recurrence_couple_space_id,
                recurrence_currency_code
            FROM public.recurrence_occurrences AS occurrence
            JOIN public.recurrence_schedules AS schedule
                ON schedule.id = occurrence.schedule_id
            JOIN public.couple_spaces AS space
                ON space.id = schedule.couple_space_id
            WHERE occurrence.id = NEW.recurrence_occurrence_id;

            IF recurrence_creator_id IS NULL THEN
                RAISE EXCEPTION 'The recurrence occurrence does not exist.';
            END IF;

            NEW.created_by := recurrence_creator_id;
            NEW.couple_space_id := recurrence_couple_space_id;
            NEW.currency_code := recurrence_currency_code;
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF auth.uid() IS NULL THEN
            RAISE EXCEPTION 'Authentication is required.';
        END IF;

        IF NEW.couple_space_id IS DISTINCT FROM OLD.couple_space_id THEN
            RAISE EXCEPTION 'The couple space cannot be changed.';
        END IF;

        IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
            RAISE EXCEPTION 'The transaction creator cannot be changed.';
        END IF;

        IF NEW.currency_code IS DISTINCT FROM OLD.currency_code THEN
            RAISE EXCEPTION 'The transaction currency cannot be changed.';
        END IF;

        IF NEW.recurrence_occurrence_id
           IS DISTINCT FROM OLD.recurrence_occurrence_id THEN
            RAISE EXCEPTION 'The transaction occurrence cannot be changed.';
        END IF;
    END IF;

    NEW.concept := NULLIF(TRIM(NEW.concept), '');

    IF NEW.expense_scope IS NULL AND NEW.transaction_type = 'expense' THEN
        NEW.expense_scope := 'personal';
    END IF;

    IF NEW.transaction_type = 'income' THEN
        NEW.expense_scope := NULL;
        NEW.is_small_expense := FALSE;
    END IF;

    RETURN NEW;
END;
$$;

CREATE FUNCTION public.materialize_recurring_transactions_internal(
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

REVOKE EXECUTE
ON FUNCTION public.materialize_recurring_transactions_internal(UUID, DATE)
FROM PUBLIC, anon, authenticated;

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
    p_is_small_expense BOOLEAN DEFAULT FALSE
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
        is_small_expense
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
        END
    );

    PERFORM public.materialize_recurring_transactions_internal(
        new_schedule_id,
        CURRENT_DATE
    );

    RETURN new_schedule_id;
END;
$$;

REVOKE EXECUTE
ON FUNCTION public.create_recurring_transaction(
    TEXT, INTEGER, DATE, TEXT, UUID, NUMERIC,
    DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN
)
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.create_recurring_transaction(
    TEXT, INTEGER, DATE, TEXT, UUID, NUMERIC,
    DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN
)
TO authenticated;

REVOKE EXECUTE
ON FUNCTION public.get_recurrence_dates(UUID, DATE, DATE)
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE
ON FUNCTION public.set_recurrence_schedule_context()
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE
ON FUNCTION public.validate_recurring_template_subclassification()
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE
ON FUNCTION public.set_recurring_transaction_template_context()
FROM PUBLIC, anon, authenticated;

REVOKE ALL
ON TABLE
    public.recurrence_schedules,
    public.recurring_transaction_templates,
    public.recurrence_occurrences
FROM PUBLIC, anon, authenticated;

GRANT SELECT
ON TABLE
    public.recurrence_schedules,
    public.recurring_transaction_templates,
    public.recurrence_occurrences
TO authenticated;

CREATE FUNCTION public.extend_recurring_transactions_internal(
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
    IF p_as_of_date IS NULL THEN
        RAISE EXCEPTION 'A reference date is required.';
    END IF;

    window_start :=
        date_trunc('month', p_as_of_date::TIMESTAMP)::DATE;

    window_end := (
        date_trunc('month', p_as_of_date::TIMESTAMP)
        + INTERVAL '12 months'
        - INTERVAL '1 day'
    )::DATE;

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
    LOOP
        total_created := total_created
            + public.materialize_recurring_transactions_internal(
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

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

GRANT USAGE ON SCHEMA cron TO postgres;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA cron TO postgres;

SELECT cron.schedule(
    'extend-recurring-transactions',
    '0 5 1 * *',
    $cron$
        SELECT public.extend_recurring_transactions_internal(CURRENT_DATE);
    $cron$
);