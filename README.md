# Our Voices, Our Terms (Consent That Speaks)

Community control of mental health data: one voice question, a council that can refuse or set terms, and a public log. Built for people who can't use forms or apps.

**Status: working prototype. It runs on synthetic data only. There are no real participants, no real phone line, and no live council.**

## The problem

Mental health AI in Nigeria now learns from people's voices. A form signed once, in front of the health worker who treats you, is a weak way to decide what happens to a recording for years. And one person's yes can't speak for a community that carries the stigma if the data leaks.

## What it does

- **One question on a keypad call (English and Nigerian Pidgin).** A day after care, each person gets a short call on any phone, away from the health worker: let the council decide for me, or never use my data beyond my care. Saying no never changes care.
- **Adults only in the pilot.** Anyone who says they are under 18 hears a kind goodbye and nothing is saved.
- **Teach-back check.** The call asks two simple questions to confirm the person understood. If they get them wrong twice, nothing is saved and a community health worker is meant to visit in person.
- **Leaving takes one call.** Change your mind, or stop everything and ask for deletion, without the health worker.
- **A council that decides every request.** Seven seats (3 community health workers, 2 young people, 2 people with lived experience). For each request the council votes yes, no, or yes on its own terms, and the terms are written into the licence. Any lived-experience member can block a request.
- **Rules held in code, not goodwill.** No use without approval; only people who chose "let the council decide" are included; a minimum group size per release; banned uses (insurance underwriting, employment screening, ad targeting, law enforcement without a court order); every licence expires (24 months at most); commercial users pay at least 10% of any fee into a fund the community spends; findings come back first.
- **Withdrawal stops all future use.** Data already given out can't be recalled, and a trained model can't unlearn, so every licence requires the recipient to stop using it and retrain without data from people who withdrew. Those notices are listed until the licence ends.
- **A public log people can listen to.** Every choice, change, vote and release is a hash-chained ledger entry. On the call, a person can hear who used their data (and when the licence ends) and the council's recent decisions.

## Run it

Needs Node.js 18+ for the tests, and any static web server for the demo.

```
node test.js                  # 25 tests
python -m http.server 8791    # then open http://127.0.0.1:8791/index.html
```

`core.js` has no dependencies. `index.html` is a single page that uses it.

## Design choices

- The call carries **consent only**. Health records never travel over the phone or WhatsApp. Voice/IVR is the default channel. A messaging app, if used at all, would carry the consent call and a pseudonymous code, never health content.
- The code is a pseudonymous six-digit number. The ledger holds no names and no health data.
- Rules and thresholds (council seats, minimum group size, red lines, licence length, fund share) are placeholders. In a real deployment the community writes them in a charter.

## Limits

- Simulation only: no telephony gateway, no real users, and no security audit.
- The Pidgin text is a draft and has not been reviewed by native speakers. Yoruba and Hausa are not written.
- A trained model can't unlearn. The licence requires retraining, and checking that it happened is for the council and a future audit step. Not built.
- Under-18s are excluded from the pilot. Guardian consent would need its own design and ethics review.
- Not legal advice. Whether voice consent satisfies Nigeria's Data Protection Act 2023, and how it fits the National Health Act, needs local legal review. Ethics review is also needed before any real use.
- Any integration with a health organisation's tools is a proposal, not something an organisation has agreed to.

## How it was built

Written by Swasti Dubey with AI assistance (Claude). The engine is covered by automated tests, and every answer in the demo comes from running that code.

## Help wanted

Native speakers of Nigerian Pidgin, Yoruba and Hausa to review and write the call scripts. Health workers, ethicists and data-protection lawyers to challenge the design. Open an issue with comments.

## Licence

MIT. See `LICENSE`.
