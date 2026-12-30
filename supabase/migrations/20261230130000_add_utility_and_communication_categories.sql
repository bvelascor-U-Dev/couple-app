-- Keep the old classification for history, but retire it from new selections.
-- Do not retire it if an existing transaction or template still requires it.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.financial_subcategories AS subcategory
        JOIN public.financial_categories AS category ON category.id = subcategory.category_id
        WHERE category.transaction_type = 'expense'
          AND category.name = 'Vivienda'
          AND subcategory.is_system = TRUE
          AND subcategory.name = 'Servicios públicos y facturas'
          AND (
              EXISTS (
                  SELECT 1 FROM public.financial_transactions AS transaction
                  WHERE transaction.subcategory_id = subcategory.id
              )
              OR EXISTS (
                  SELECT 1 FROM public.recurring_transaction_templates AS template
                  WHERE template.subcategory_id = subcategory.id
              )
          )
    ) THEN
        RAISE EXCEPTION 'Servicios públicos y facturas is still in use. Reclassify its transactions and recurring templates before retiring it.';
    END IF;
END;
$$;

INSERT INTO public.financial_categories (name, transaction_type, sort_order)
VALUES ('Comunicaciones', 'expense', 25)
ON CONFLICT (transaction_type, name) DO NOTHING;

WITH subcategories (category_name, name, sort_order) AS (
    VALUES
        ('Vivienda', 'Agua', 31),
        ('Vivienda', 'Energía eléctrica', 32),
        ('Vivienda', 'Gas', 33),
        ('Comunicaciones', 'Internet del hogar', 10),
        ('Comunicaciones', 'Plan de celular', 20),
        ('Comunicaciones', 'Recargas y paquetes de datos', 30),
        ('Comunicaciones', 'Telefonía fija', 40)
)
INSERT INTO public.financial_subcategories (category_id, name, is_system, sort_order)
SELECT category.id, subcategory.name, TRUE, subcategory.sort_order
FROM subcategories AS subcategory
JOIN public.financial_categories AS category
    ON category.name = subcategory.category_name
   AND category.transaction_type = 'expense'
ON CONFLICT DO NOTHING;

UPDATE public.financial_subcategories AS subcategory
SET is_active = FALSE
FROM public.financial_categories AS category
WHERE category.id = subcategory.category_id
  AND category.transaction_type = 'expense'
  AND category.name = 'Vivienda'
  AND subcategory.is_system = TRUE
  AND subcategory.name = 'Servicios públicos y facturas'
  AND subcategory.is_active = TRUE;
