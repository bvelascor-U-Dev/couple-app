
ALTER TABLE public.recurrence_schedules
ADD COLUMN previous_schedule_id UUID
    REFERENCES public.recurrence_schedules(id) ON DELETE RESTRICT,
ADD COLUMN closed_from_date DATE,
ADD COLUMN closure_reason TEXT,
ADD CONSTRAINT recurrence_schedule_previous_unique UNIQUE (previous_schedule_id),
ADD CONSTRAINT recurrence_schedule_not_own_predecessor CHECK (
    previous_schedule_id IS DISTINCT FROM id
),
ADD CONSTRAINT recurrence_schedule_closure_check CHECK (
    (closed_from_date IS NULL AND closure_reason IS NULL)
    OR (
        closed_from_date IS NOT NULL
        AND closed_from_date >= start_date
        AND closure_reason IN ('replaced', 'stopped')
        AND is_active = FALSE
    )
);

COMMENT ON COLUMN public.recurrence_schedules.previous_schedule_id IS
'Links a new schedule version to the schedule it replaces. NULL identifies an original rule.';
COMMENT ON COLUMN public.recurrence_schedules.closed_from_date IS
'First scheduled date removed from this version when it is replaced or stopped.';
COMMENT ON COLUMN public.recurrence_schedules.closure_reason IS
'Whether this version was replaced by a successor or stopped by its owner.';


CREATE FUNCTION public.guard_recurrence_occurrence_insert()
RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    selected_schedule public.recurrence_schedules%ROWTYPE;
BEGIN
    SELECT * INTO selected_schedule
    FROM public.recurrence_schedules
    WHERE id = NEW.schedule_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The recurrence schedule does not exist.';
    END IF;

    IF NOT selected_schedule.is_active
       OR NEW.scheduled_date < selected_schedule.start_date
       OR (
           selected_schedule.end_date IS NOT NULL
           AND NEW.scheduled_date > selected_schedule.end_date
       )
       OR (
           selected_schedule.closed_from_date IS NOT NULL
           AND NEW.scheduled_date >= selected_schedule.closed_from_date
       ) THEN
        RETURN NULL;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER guard_recurrence_occurrence_insert
BEFORE INSERT ON public.recurrence_occurrences
FOR EACH ROW
EXECUTE FUNCTION public.guard_recurrence_occurrence_insert();

REVOKE EXECUTE ON FUNCTION public.guard_recurrence_occurrence_insert()
FROM PUBLIC, anon, authenticated;

-- This RPC affects the selected occurrence and later ones. A new first date
-- may move within the current month, but cannot overlap a preserved occurrence.
-- Future one-off exceptions are replaced by the new version; earlier ones stay.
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
    p_is_small_expense BOOLEAN DEFAULT FALSE
)
RETURNS UUID
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    old_schedule_id UUID;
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
        p_is_small_expense => p_is_small_expense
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

REVOKE EXECUTE ON FUNCTION public.change_recurring_transaction_from(
    UUID, DATE, TEXT, INTEGER, TEXT, UUID, NUMERIC,
    DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN
)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.change_recurring_transaction_from(
    UUID, DATE, TEXT, INTEGER, TEXT, UUID, NUMERIC,
    DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN
)
TO authenticated;

COMMENT ON FUNCTION public.change_recurring_transaction_from(
    UUID, DATE, TEXT, INTEGER, TEXT, UUID, NUMERIC,
    DATE, SMALLINT[], SMALLINT, UUID, TEXT, TEXT, BOOLEAN
) IS
'Atomically closes an owned recurrence version at a selected occurrence, preserves earlier records, and creates a linked successor schedule.';

CREATE FUNCTION public.stop_recurring_transaction_from(p_occurrence_id UUID)
RETURNS INTEGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    selected_schedule_id UUID;
    selected_couple_space_id UUID;
    selected_creator_id UUID;
    selected_is_active BOOLEAN;
    selected_date DATE;
    removed_count INTEGER;
    current_month_start DATE := date_trunc('month', CURRENT_DATE::TIMESTAMP)::DATE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.';
    END IF;

    IF p_occurrence_id IS NULL THEN
        RAISE EXCEPTION 'A selected occurrence is required.';
    END IF;

    SELECT
        schedule.id,
        schedule.couple_space_id,
        schedule.created_by,
        schedule.is_active,
        occurrence.scheduled_date
    INTO
        selected_schedule_id,
        selected_couple_space_id,
        selected_creator_id,
        selected_is_active,
        selected_date
    FROM public.recurrence_occurrences AS occurrence
    JOIN public.recurrence_schedules AS schedule
        ON schedule.id = occurrence.schedule_id
    JOIN public.financial_transactions AS financial_transaction
        ON financial_transaction.recurrence_occurrence_id = occurrence.id
    WHERE occurrence.id = p_occurrence_id
    FOR UPDATE OF schedule;

    IF selected_schedule_id IS NULL THEN
        RAISE EXCEPTION 'The selected recurring transaction does not exist.';
    END IF;

    IF selected_creator_id IS DISTINCT FROM auth.uid()
       OR NOT public.is_couple_space_member(selected_couple_space_id) THEN
        RAISE EXCEPTION 'Only the recurrence owner can stop this series.';
    END IF;

    IF NOT selected_is_active THEN
        RAISE EXCEPTION 'This recurrence version is already closed.';
    END IF;

    IF selected_date < current_month_start THEN
        RAISE EXCEPTION 'A series stop cannot rewrite an earlier month.';
    END IF;

    UPDATE public.recurrence_schedules
    SET is_active = FALSE,
        closed_from_date = selected_date,
        closure_reason = 'stopped'
    WHERE id = selected_schedule_id;

    DELETE FROM public.financial_transactions AS financial_transaction
    USING public.recurrence_occurrences AS occurrence
    WHERE financial_transaction.recurrence_occurrence_id = occurrence.id
      AND occurrence.schedule_id = selected_schedule_id
      AND occurrence.scheduled_date >= selected_date;

    GET DIAGNOSTICS removed_count = ROW_COUNT;

    DELETE FROM public.recurrence_occurrences AS occurrence
    WHERE occurrence.schedule_id = selected_schedule_id
      AND occurrence.scheduled_date >= selected_date;

    RETURN removed_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.stop_recurring_transaction_from(UUID)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.stop_recurring_transaction_from(UUID)
TO authenticated;

COMMENT ON FUNCTION public.stop_recurring_transaction_from(UUID) IS
'Atomically stops an owned recurrence at a selected occurrence, removes that occurrence and later generated records, and preserves earlier records.';
