# Consent That Speaks

Voice-first consent, community governance and benefit-sharing for health data, for people who can't use forms or apps.

**Status: working prototype. It runs on synthetic data only. There are no real participants, no real phone line, and no live council.**

## The problem

Mental health data from African communities is used to train AI, often without real consent or any benefit coming back. Consent forms and apps fail the people with the least power: they assume literacy, smartphones and a single bundled "I agree".

## What it does

- **Keypad consent call (English and Nigerian Pidgin).** Four separate yes/no choices: keep my record for my care, use it for community research, use it to train AI, share it with outside groups. Saying no never affects care.
- **Teach-back check.** The call asks two simple questions to confirm the person understood. If they get them wrong twice, nothing is saved and a community health worker is meant to visit in person.
- **Change your mind in the same call.** Change one choice, or withdraw everything and ask for deletion. A person can also hear who has used their data.
- **Community council.** Every data request is checked against rules written in code, then voted on by a seven-seat council (3 community health workers, 2 young people, 2 people with lived experience). Any lived-experience member can block a request.
- **Hard rules in code.** A minimum number of consenting people per release, banned uses (insurance underwriting, employment screening, ad targeting, law enforcement without a court order), and a minimum share of any fee going back to the community.
- **Open ledger.** Every consent, change, vote and release is a hash-chained entry. Editing or deleting history is detected.
- **Withdrawal after release.** Data already given out can't be recalled, so people who withdraw after a release are listed as notices owed to the recipient to stop using and delete it.

## Run it

Needs Node.js 18+ for the tests, and any static web server for the demo.

```
node test.js                  # 19 tests
python -m http.server 8791    # then open http://127.0.0.1:8791/index.html
```

`core.js` has no dependencies. `index.html` is a single page that uses it.

## Design choices

- The call carries **consent only**. Health records never travel over the phone or WhatsApp. Voice/IVR is the default channel. A messaging app, if used at all, would carry consent prompts and a pseudonymous code, never health content.
- The code is a pseudonymous six-digit number. The ledger holds no names and no health data.
- Rules and thresholds (council seats, minimum group size, red lines, benefit floor) are placeholders. In a real deployment the community decides them in a charter.

## Limits

- Simulation only: no telephony gateway, no real users, and no security audit.
- The Pidgin text is a draft and has not been reviewed by native speakers. Yoruba and Hausa are not written.
- Guardian consent for under-18s and youth council seats are planned, not built.
- Not legal advice. Whether voice consent satisfies Nigeria's Data Protection Act 2023, and how it fits the National Health Act, needs local legal review. Ethics review is also needed before any real use.
- Any integration with a health organisation's tools is a proposal, not something an organisation has agreed to.

## How it was built

Written by Swasti Dubey with AI assistance (Claude). The engine is covered by automated tests, and every answer in the demo comes from running that code.

## Help wanted

Native speakers of Nigerian Pidgin, Yoruba and Hausa to review and write the call scripts. Health workers, ethicists and data-protection lawyers to challenge the design. Open an issue with comments.

## Licence

MIT. See `LICENSE`.
