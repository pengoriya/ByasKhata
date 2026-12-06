# Byaj Khata

A private, cloud-backed ledger for one lending business. The app records borrowers, gold pledged as collateral, loan terms, payments, and estimated compound-interest balances. It uses Supabase for authentication and storage and can be deployed as a static Vite app.

## Local development

1. Use the connected Supabase project (`wjlwnnpkghvwyuotnnyw`), or create another project and update the app environment variables.
2. In its SQL Editor, run [`supabase/migrations/20261202000000_initial_ledger.sql`](./supabase/migrations/20261202000000_initial_ledger.sql), then [`supabase/migrations/20261206000000_ledger_photos_and_settlement.sql`](./supabase/migrations/20261206000000_ledger_photos_and_settlement.sql).
3. In Supabase Authentication settings, turn off public sign-ups and create the administrator user from the dashboard. Sign in to this app using that user's email and password; there is no public account-registration flow.
4. The project URL and publishable key are configured as browser-safe defaults. To override them locally, copy `.env.example` to `.env.local` and set the project URL and publishable/anon key. Never put a Supabase service-role key in the browser app or its environment.
5. Open `/login.html` to sign in. Successful sign-in redirects to the dashboard at `/`; opening the dashboard without a session redirects back to the login page.
6. Install dependencies and start the development server:

   ```sh
   npm install
   npm run dev
   ```

The database migration enables row-level security on every table and restricts rows to their authenticated owner. Keep the Supabase project private and use HTTPS in production.

## Deploy to Vercel

Import this repository into Vercel. Use the Vite defaults (`npm run build`, output directory `dist`). Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as project environment variables, then deploy. These are client-side values; the database's row-level security—not a hidden frontend key—protects the records.

The repository does not contain project credentials and cannot deploy until you create/configure your Supabase and Vercel projects. Back up the database regularly using Supabase's supported backup/export options.

## Loan and gold records

Each loan stores a borrower, principal, annual rate, monthly or yearly compounding, and start date. Up to five optional consumer slip photos can be attached when creating a loan. On mobile, use **Take photo** to capture directly with the camera; each capture is added to a preview list alongside photos selected with **Choose photos**. Photos are resized and stored with the loan in Supabase, and are available from the consumer history and loan details. Each pledged gold item stores a description, gross and net weight in grams, purity/karat, assessed value, and valuation date. Assessed value is entered manually; there is no live gold-price feed or automatic loan-to-value rule. Payments and their optional photos are recorded in Supabase by date and amount. Additional pledged items can be added from loan details.

Interest is estimated using the existing compound-interest calculation and actual elapsed days in each calendar year (365 or 366 days). Payments reduce the outstanding balance on their recorded dates. Confirm the calculation and lending terms with your accountant or legal adviser before relying on them for customer statements; this app does not calculate late fees or legal/compliance requirements.

## Importing paper records

Use **CSV template** in the signed-in app, fill it in with a spreadsheet program, save as CSV, then choose **Import CSV**. Required headers are included in the template. Use one row per pledged item; rows with the same `loan_ref` are grouped into one loan and must repeat identical loan details. Keep each loan reference unique within the import file. Loan payments are not included in this template and should be entered from the loan details after import.

An import stops at the first database error and reports how many loans were saved, so review the ledger before retrying an interrupted file to avoid duplicate entries. Existing browser-only local-storage records are not automatically copied to Supabase; export or record them before switching to the cloud ledger.

## Tests

```sh
npm test
```
