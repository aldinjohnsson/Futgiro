/*
# Fix match price constraint after the court total-rent model

1. Modified tables
- `matches`: the old constraint `matches_prices_when_paid` required both `price_normal` and `price_app`
  for paid matches. The app now stores only the court's total rent in `price_normal` and no longer
  sends `price_app`, so creating a match at a court with a price was rejected.
- The constraint is replaced by one that only requires `price_normal` (the total rent) when
  `requires_payment` is true. `price_app` stays as an optional, unused column.

2. Security
- No policy or grant changes.

3. Notes
- Existing rows already satisfy the new, weaker rule. Safe to re-run.
*/

ALTER TABLE matches DROP CONSTRAINT IF EXISTS matches_prices_when_paid;

ALTER TABLE matches ADD CONSTRAINT matches_prices_when_paid CHECK (
  NOT requires_payment OR price_normal IS NOT NULL
);
