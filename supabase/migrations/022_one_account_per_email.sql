-- One email = one account. Supabase already stores each email once; this also treats Gmail
-- address variants as the same email, because Gmail delivers them to the same inbox:
--   john.doe@gmail.com = johndoe@gmail.com = johndoe+shop@gmail.com = JohnDoe@googlemail.com
-- A sign-up (password or Google) with a variant of an existing email is refused; the app shows
-- "An account with this email already exists. Log in, or reset your password."
-- Run order: 22. Safe to re-run.

CREATE OR REPLACE FUNCTION public.canonical_email(p_email TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_email IS NULL THEN NULL
    WHEN lower(split_part(p_email, '@', 2)) IN ('gmail.com', 'googlemail.com') THEN
      replace(split_part(lower(split_part(p_email, '@', 1)), '+', 1), '.', '') || '@gmail.com'
    ELSE lower(trim(p_email))
  END;
$$;

CREATE OR REPLACE FUNCTION public.guard_unique_email()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF NEW.email IS NULL OR NEW.email = '' THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1 FROM auth.users u
     WHERE u.id <> NEW.id
       AND u.email IS NOT NULL
       AND public.canonical_email(u.email) = public.canonical_email(NEW.email)
  ) THEN
    RAISE EXCEPTION 'This email already has an account' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS one_account_per_email ON auth.users;
CREATE TRIGGER one_account_per_email
  BEFORE INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_unique_email();

REVOKE ALL ON FUNCTION public.guard_unique_email() FROM PUBLIC, anon, authenticated;
