ALTER POLICY "Members can view permitted savings goals"
ON public.savings_goals
USING (
    public.is_couple_space_member(couple_space_id)
    AND (
        created_by = (SELECT auth.uid())
        OR visibility = 'couple'
    )
);