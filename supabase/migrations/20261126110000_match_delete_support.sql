/*
# Deleting a match: live updates for removed invitations

1. Plain-English summary
- Deleting a match (allowed for its creator and the owner of the court, by the existing policy) already
  removes its players and invitations, and frees the court time, because those rows are tied to the match.
- This makes the invitation table send the full old row when a row is removed, so apps that are open learn
  about a removed invitation right away instead of on the next refresh.

2. Modified table: `match_invitations`
- Replica identity set to full (no change to the data).

3. Security
- No policy changes. Only the person who invited and the invited player receive these updates.

4. Notes
- Safe to re-run.
*/

ALTER TABLE public.match_invitations REPLICA IDENTITY FULL;
