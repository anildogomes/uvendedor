
CREATE OR REPLACE FUNCTION public.preserve_product_image_on_data_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  -- Regra rígida: importações e updates parciais NUNCA apagam a imagem.
  -- Se o registro atual tem imagem e o UPDATE tentou zerar (NULL ou string vazia),
  -- restauramos a imagem original independentemente de outros campos terem mudado.
  IF OLD.image_url IS NOT NULL
     AND OLD.image_url <> ''
     AND (NEW.image_url IS NULL OR NEW.image_url = '') THEN
    NEW.image_url := OLD.image_url;
  END IF;

  RETURN NEW;
END;
$function$;
