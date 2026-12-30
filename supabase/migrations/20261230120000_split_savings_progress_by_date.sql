DROP FUNCTION public.get_savings_goals_progress(UUID);

CREATE FUNCTION public.get_savings_goals_progress(p_couple_space_id UUID)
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
        sums.total, sums.mine, sums.partner,
        GREATEST(goal.target_amount - sums.total, 0::NUMERIC),
        ROUND(sums.total * 100 / goal.target_amount, 2),
        sums.to_date, sums.mine_to_date, sums.partner_to_date,
        GREATEST(goal.target_amount - sums.to_date, 0::NUMERIC),
        ROUND(sums.to_date * 100 / goal.target_amount, 2)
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
    WHERE goal.couple_space_id = p_couple_space_id
    ORDER BY goal.created_at DESC, goal.id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_savings_goals_progress(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_savings_goals_progress(UUID) TO authenticated;

COMMENT ON FUNCTION public.get_savings_goals_progress(UUID) IS
'Returns recorded contributions through CURRENT_DATE and totals including recorded future contributions, under caller RLS. CURRENT_DATE uses the database session timezone. Existing total and member fields include future contributions. Remaining amounts cannot be negative; percentages may exceed 100. No unmaterialized future occurrences are estimated.';
