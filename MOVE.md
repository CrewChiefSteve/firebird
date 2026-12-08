# Moving Firebird's sign-in to firebird.crewchiefsteve.com

**Status: the address changed on December 8, 2026 at 10:30 Eastern.** Steps 1 to 5
are done, and step 6 is done when this is merged. The check (step 7) and the
phone builds (step 8) follow.

Seen so far, for the product's own move:

- The key Clerk issued is the one worked out beforehand from the new address.
- Clerk gave the three email records a new id at the new address and asked
  for a sixth record, a DMARC one. `ops/clerk-move-dns.json` holds the six as
  Clerk lists them; the three email records guessed beforehand were wrong.
- The old sign-in address, `clerk.crewchiefsteve.com`, stopped answering
  within seconds of the change, with its DNS record still in place.

## Why

Firebird's sign-in application (Clerk app "Firebird") holds the root address
`crewchiefsteve.com`: in September Clerk put its records on the root, not on
the firebird subdomain (`CUTOVER.md`, step 1). The CrewChiefSteve product
needs that root for its own sign-in (ccs-ecosystem `docs/app-address-move.md`,
section 5 B), and only one application can hold it.

So Firebird's sign-in moves to `firebird.crewchiefsteve.com`, where the site
already is. The site's address does not change. Nothing in the database
changes.

## What the crew will notice

- Everyone is signed out once (four accounts, counted December 8). Sign in
  again the same way: Google, or the emailed code.
- From step 4 until step 6 is done, sign-in does not work on the site or in
  the phone app. Plan on 15 to 30 minutes. The public pages stay up. Hours
  already on the clock are in the database and are not touched.
- A phone with a build from before the move may not sign in until it has the
  new build (step 8). What it does is written down in step 7.

Pick a time nobody is on the shop board.

## The steps, in order

Steps 1 to 3 change nothing anyone can see and can be done any time before.

| # | Step | Who |
|---|---|---|
| 1 | Sign the AWS command line in: `aws login` | Steve |
| 2 | Add the new DNS names (five beforehand, six once Clerk lists them): `bash ops/clerk-move-dns.sh` from `C:\firebird`. New names only; nothing existing is touched | Claude or Steve |
| 3 | Google sign-in: add the new return address (below) | Steve |
| 4 | **Change the address in Clerk** (below). Everyone is signed out here | Steve |
| 5 | Wait until Clerk shows DNS and SSL as verified. Compare the five records it lists with `ops/clerk-move-dns.json`; if one differs, correct the file and run step 2 again | Claude reads it through the Clerk connector |
| 6 | New key into Vercel, new issuer into Convex, then merge this pull request (below) | Claude sets the two values; Steve merges |
| 7 | Run the check (below) and write down the four answers | Steve signs in; Claude reads the rest |
| 8 | Build the phone app again and put it on the crew's phones | Steve |

### Step 3: Google's return address

Google Cloud Console → APIs & Services → Credentials → the OAuth client whose
ID starts `1030630738306-70qr` → **Authorized redirect URIs** → add

```
https://clerk.firebird.crewchiefsteve.com/v1/oauth_callback
```

and save. Leave the old address in the list until the product's sign-in has
moved; the product will need that same old address for itself.

### Step 4: change the address in Clerk

dashboard.clerk.com → **Firebird** → Production → Configure → **Domains** →
**Configure** beside `crewchiefsteve.com` → **Danger zone** → **Change domain**.

- Type `firebird.crewchiefsteve.com`.
- Choose **Secondary application**. Clerk's words: "if both your app and
  Clerk should be scoped to the subdomain". **Primary application** would
  leave Clerk on the root, which is what happened in September.
- Confirm.

Clerk's sign-in address becomes `clerk.firebird.crewchiefsteve.com` and a new
public key is issued. The key is that address in another form, so it should be
the one already in `mobile/eas.json` on this branch. Check that it is: Clerk →
API keys, the publishable key.

### Step 6: the new key and the new issuer

From `C:\firebird`, once step 5 shows verified:

```bash
vercel env rm NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY production --yes --scope crewchiefsteveai-projects; printf '%s' 'pk_live_Y2xlcmsuZmlyZWJpcmQuY3Jld2NoaWVmc3RldmUuY29tJA' | vercel env add NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY production --scope crewchiefsteveai-projects
npx convex env set --prod CLERK_JWT_ISSUER_DOMAIN https://clerk.firebird.crewchiefsteve.com
```

Then merge this pull request. The Deploy workflow deploys the Convex
functions and the site, and the site is built with the new key.

If signed-in pages fail after that with the new key in place, the **secret**
key changed too (Clerk's documentation does not say either way). Clerk → API
keys → copy the secret key, put it in Vercel as `CLERK_SECRET_KEY` with the
command in `CUTOVER.md` step 2, and run the Deploy workflow again. Write down
that it changed.

### Step 7: the check

| Check | Passes when |
|---|---|
| Site, Google | `firebird.crewchiefsteve.com/sign-in` signs in with Google and `/shop` opens |
| Site, email | the same with the emailed code; the email arrives |
| Shop board | Clock, Board, Parts, Ledger, Posts and Payroll load; a punch saves |
| Accounts | all four accounts are still there, with their Google links (Clerk → Users) |
| Public pages | `/`, the build log, `/privacy`, `/support`, `/delete-account` load signed out |
| Phone, old build | written down either way: it keeps working, or what it says |

Write down, for the product's own move (ccs-ecosystem
`docs/app-address-move.md`, section 7):

1. Minutes from step 4 until Clerk showed DNS and SSL verified.
2. Did the secret key change?
3. What did a phone with the old build do?
4. Were the accounts, passwords and Google links untouched?

### Step 8: the phone app

```
cd mobile
npx eas-cli@latest build --profile preview --platform all
```

Install the new builds on the crew's phones. The `preview` and `production`
profiles in `mobile/eas.json` carry the new key on this branch, so do not
build from this branch before step 4: that build could not sign in.

## Afterwards

- Leave Firebird's five old records on the root (`clerk`, `accounts`,
  `clkmail`, `clk._domainkey`, `clk2._domainkey`). The product's sign-in takes
  those names when it moves and its own cutover replaces their values.
- Sign-in emails will come from `firebird.crewchiefsteve.com`.
- The pledge emails (Resend, `ops/resend-dns.sh`) are not part of this.

## If it has to be undone

Change the address back the same way: step 4 with `crewchiefsteve.com` and
**Primary application**, then the old key and the old issuer from `CUTOVER.md`
step 3. This has not been tried, and Clerk's documentation does not describe
an undo.
