# BizMind AI: Supabase email templates

**Easiest:** fill in the sign-in keys in `.env.local` and run `npm run auth:configure -- --apply`: it uploads
these templates with their subjects. Or paste them by hand in **Supabase → Authentication → Emails → Templates**. For each template, set the
**Subject**, then replace the whole **Body** with the HTML file's contents, and click **Save**.

| Supabase template | Subject | Body file |
|---|---|---|
| Confirm sign up | `Confirm your BizMind AI account` | `confirm-signup.html` |
| Reset password | `Reset your BizMind AI password` | `reset-password.html` |
| Change email address | `Confirm your new email for BizMind AI` | `change-email.html` |
| Invite user | `You're invited to BizMind AI` | `invite.html` |

Why: Supabase's default links only work in the same browser that asked for the email. These
templates link to `/auth/confirm?token_hash=…`, which works on **any device or browser**
(handled by `src/app/auth/callback/route.ts`).

`{{ .SiteURL }}` is the **Site URL** in Authentication → URL Configuration. Keep it as
`http://localhost:3000` while developing, and change it to the real domain when the site goes online.
Also add `https://your-domain/**` to **Redirect URLs** then.
