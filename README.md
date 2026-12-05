<p align="center"><img src="docs/mark.svg" width="88" alt="Strata mark" /></p>

<h1 align="center">Strata</h1>

<p align="center"><b>One stock, cut into the layer you actually want.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/contract_tests-446_passing-2f9d6b" alt="446 contract tests passing" />
  <img src="https://img.shields.io/badge/stress_soak-500_weeks_conserved-2f9d6b" alt="500 random weeks conserved" />
  <img src="https://img.shields.io/badge/network-Base-1652f0" alt="Base" />
  <img src="https://img.shields.io/badge/oracle-Chainlink-375bd2" alt="Chainlink" />
  <img src="https://img.shields.io/badge/collateral-100%25-c8893a" alt="Fully collateralized" />
</p>

- **Built by:** Favour ([@Favour_D_Crier](https://x.com/Favour_D_Crier))
- **For:** Base's Stocks Maxxing Season, Programmable Stock Markets track
- **Network:** Base
- **Stocks:** the 13 Coinbase tokenized stocks with Chainlink price feeds on Base

<p align="center"><img src="app/public/scenes/hero.webp" alt="A layered rock shaped like a rising stock chart. One character rides the rising top, one mines coins off the crust, one guards coins on the bottom layer." width="100%" /></p>

---

## Start with one person and one stock

Ada holds **$1,000 of NVDA** as a tokenized stock on Base. Owning it gives her exactly one deal: every dollar of the climb and every dollar of the drop. That's rarely what she actually wants.

**Some weeks she's nervous.** She thinks NVDA could run, but a 20% drop would hurt more than she can stomach. She wants the upside with a floor under her. That product exists. It's called a principal-protected note, and banks sell it to wealthy clients with large minimums and fees baked in where nobody can see them. Ada can't buy one.

**Some weeks she's confident.** She wants more NVDA than her $1,000 buys. Her options are perps, which charge funding every hour and can liquidate her on one bad candle, or borrowing, which can do the same.

**Some weeks she just holds.** Her NVDA sits there doing nothing. She'd happily give up some upside for steady income.

Tokenized stocks made NVDA programmable. But today the only things you can do with one are hold it, trade it, or borrow against it. **Strata does the rest.** It takes one tokenized stock and cuts it into layers, the way geology cuts rock: each layer has a different risk, a different reward, and a different owner.

## This already exists. Just not for Ada.

Traditional finance has a name for these layers: structured products. They're one of the largest businesses on Wall Street and in European private banking. Research from Structured Retail Products puts [global outstanding notional at about $2.55 trillion](https://www.blog.numerix.com/node/1290), with new issuance in 2025 at roughly 2.8 times its 2021 level, and [about half of the market is linked to equities](https://www.structuredretailproducts.com/insights/83841/equities-dominate-underlying-assets-in-global-markets).

That money flows through a model with three flaws:

1. **The bank sets the price and hides it.** The buyer sees a participation rate, never the option it came from, so they can't tell what they paid.
2. **"Protected" means protected by the bank.** A note's floor is a promise from its issuer. When Lehman Brothers failed in 2008, people holding its principal-protected notes became unsecured creditors.
3. **It's gated.** Minimums, accreditation and a private banker stand between the product and most of the world.

DeFi tried this once, with the options vaults of 2021 and 2022. They sold weekly covered calls on ETH and BTC through auctions, mostly to a handful of market makers. Yield depended on who showed up to bid, and the buyers were never ordinary users.

Strata keeps the products and changes the plumbing. **The price is a public formula, computed in the contract. The floor is real USDC sitting in the vault, not anyone's promise. The buyer on the other side is another user, not a desk.**

## The three layers

| Layer | Product | You deposit | You get | Your worst case |
|---|---|---|---|---|
| **Floor** | **Protected note** | USDC | A floor you pick (90 to 99% of your USDC, held in the vault), plus a multiple of the stock's climb past a strike you pick | You lose the gap between 100% and your floor. Nothing more. |
| **Floor / Upside** | **Tranches** | The stock token | **Senior:** a fixed rate, paid first. **Junior:** leveraged exposure, with no funding payments and no liquidation | **Senior:** loses only after a deep drop (about 40% at a 60% senior share). **Junior:** can go to zero, and knows exactly where. |
| **Crust** | **Autocall yield** | The stock token | Weekly premium in USDC, paid by note buyers. Close a week up 5% or more and you're paid out automatically | Like holding the stock, minus some upside in a strong week |

The layers feed each other. **Note buyers' premiums are what yield depositors earn. Juniors pay seniors a fixed rate in exchange for leverage.** Every promise one side receives is paid for by the other side, and by nobody else.

## One week in Strata, with real numbers

Everyone deposits on Monday with NVDA at $150. The yield pool holds 50 NVDA, 20 of them from our yield depositor. Every number below is exactly what the contracts compute (mirrored in [`math/strata_math.py`](math/strata_math.py)).

| Who | Deposits | Terms locked on Monday |
|---|---|---|
| Senior | $600 of NVDA | 9.8% APR, paid before the junior gets anything |
| Junior | $400 of NVDA | 2.5x NVDA exposure (the vault is $1,000, the junior put in $400) |
| Note buyer | $1,000 USDC | 95% floor, +5% strike, 3.09x participation above the strike |
| Yield depositor | 20 NVDA ($3,000) | 40% of the pool, so 40% of this week's premium: about 0.63% on the whole deposit |

The week settles at the first Chainlink price published after expiry:

| Who | NVDA **+20%** | NVDA **+8%** | NVDA **flat** | NVDA **−20%** |
|---|---|---|---|---|
| Senior | **+0.19%** | **+0.19%** | **+0.19%** | **+0.19%**, untouched |
| Junior | **+49.7%** | +19.7% | −0.3% | −50.3% |
| Note buyer | **+41.4%** | +4.3% | −5.0% (the floor) | **−5.0%** (the floor) |
| Yield depositor | +14.5% (autocalled) | +7.4% (autocalled) | **+0.63%** | −19.4% |
| Just holding NVDA | +20% | +8% | 0% | −20% |

Read it across. The **senior** made the same small, safe return in every world. The **junior** got 2.5x the move, both ways. The **note buyer** lost 5% instead of 20% in the bad week and made double the stock in the great one. The **yield depositor** beat holding in the quiet and falling weeks and gave up some upside in the strong ones. Same stock, same week, five different outcomes, because each person picked a layer.

Two thresholds worth knowing. The note gets back its full $1,000 once NVDA closes up about 6.6%, and beats holding NVDA past about +9.8%. The senior doesn't lose a cent until NVDA falls about 40% in a single week. At −45%, the junior is wiped out and the senior gets back $550 of their $600.

## The shape of each layer

Each chart shows a week's return across NVDA moves. **Grey is just holding NVDA. Amber is the layer.**

<table>
<tr><td width="50%">

```mermaid
---
config:
  themeVariables:
    xyChart:
      plotColorPalette: "#9aa0a6, #c8893a"
---
xychart-beta
    title "Protected note (95% floor, +5% strike)"
    x-axis "NVDA move (%)" [-30, -20, -10, 0, 5, 10, 20, 30]
    y-axis "Return (%)" -40 --> 80
    line [-30, -20, -10, 0, 5, 10, 20, 30]
    line [-5, -5, -5, -5, -5, 10.5, 41.4, 72.3]
```

</td><td width="50%">

```mermaid
---
config:
  themeVariables:
    xyChart:
      plotColorPalette: "#9aa0a6, #c8893a"
---
xychart-beta
    title "Junior tranche (60% senior)"
    x-axis "NVDA move (%)" [-30, -20, -10, 0, 5, 10, 20, 30]
    y-axis "Return (%)" -80 --> 80
    line [-30, -20, -10, 0, 5, 10, 20, 30]
    line [-75.3, -50.3, -25.3, -0.3, 12.2, 24.7, 49.7, 74.7]
```

</td></tr>
<tr><td width="50%">

```mermaid
---
config:
  themeVariables:
    xyChart:
      plotColorPalette: "#9aa0a6, #c8893a"
---
xychart-beta
    title "Senior tranche (9.8% APR)"
    x-axis "NVDA move (%)" [-30, -20, -10, 0, 5, 10, 20, 30]
    y-axis "Return (%)" -40 --> 40
    line [-30, -20, -10, 0, 5, 10, 20, 30]
    line [0.19, 0.19, 0.19, 0.19, 0.19, 0.19, 0.19, 0.19]
```

</td><td width="50%">

```mermaid
---
config:
  themeVariables:
    xyChart:
      plotColorPalette: "#9aa0a6, #c8893a"
---
xychart-beta
    title "Autocall yield (40% of pool)"
    x-axis "NVDA move (%)" [-30, -20, -10, 0, 5, 10, 20, 30]
    y-axis "Return (%)" -40 --> 40
    line [-30, -20, -10, 0, 5, 10, 20, 30]
    line [-29.4, -19.4, -9.4, 0.6, 5.6, 8.6, 14.5, 20.3]
```

</td></tr>
</table>

## How a note gets its price

Nothing about a note is negotiated. Here's the full derivation for the note above, the same arithmetic `quote()` runs onchain:

1. **Split the deposit.** A 95% floor keeps **$950** in the vault as USDC. The other **$50** is the premium.
2. **Read how busy the pool is.** Implied vol rises with utilization: `σ = σ_base × (1 + 0.6 × u²)`. NVDA's base is 50%. The contract prices at utilization *after* this note, iterating twice, which lands at **σ = 62.7%**.
3. **Price one call.** Black-Scholes for a 7-day call struck at +5%, with 4.5% risk-free: **0.01618** per dollar of notional.
4. **Buy as many as the premium allows.** Participation = 0.05 / 0.01618 = **3.09x**, so the note has $3,090 of notional exposure above the strike. Capped at 5x.
5. **Lock real stock behind it.** Writers lock 3,090 / 150 = **20.6 NVDA**, one token per token of exposure. If the pool can't lock that much, the purchase reverts.
6. **Pay writers.** The $50 premium goes to the yield pool, minus a 5% protocol fee ($2.50).

The buyer sees steps 1 to 4 in the ticket before signing, and passes a minimum participation so the price can't move against them between quote and transaction.

**The utilization markup matters.** Without it, the first buyer of a week would drain the pool at the cheapest price. With it, every extra note costs a little more, writers are paid more when their stock is in demand, and the pool never runs dry at a bad price.

## How the senior rate is set

The senior's rate depends on how much of the vault is senior: `coupon = 5% + 7.5% × (u / 0.75)²`, where u is the senior share. More senior money means each senior dollar is protected by less junior money, so it earns more. Senior is capped at 75% of any vault.

| Senior share | Senior rate (APR) | Senior safe down to | Junior leverage |
|---|---|---|---|
| 25% | 5.83% | −75% | 1.33x |
| 50% | 8.33% | −50% | 2.0x |
| 60% | 9.80% | −40% | 2.5x |
| 75% (cap) | 12.50% | −25% | 4.0x |

The curve is convex on purpose. The rate barely moves while juniors heavily outnumber seniors, then climbs steeply as protection gets thin. That pulls juniors in exactly when the vault needs them.

## Where the money is, at every moment

Strata never lends, never borrows, and never liquidates. Every vault holds **all** of its worst case from the moment a position opens:

1. **Deposits sit in the vault.** Stock tokens for tranches and yield, USDC for notes.
2. **A note's floor never leaves the vault.** Your 95% stays there as USDC until you claim it.
3. **Every call a note buys is covered 1:1 by stock in the yield pool.** If the pool can't cover a note, the purchase is refused.
4. **At settlement, payouts are a pure split of what's in the vault.** The rule the contracts enforce, at every possible price:

> **paid to side A + paid to side B + protocol fee = what's in the vault**

5. **Claims pay out the split.** Nothing is created and nothing goes missing. The only value Strata keeps is 5% of note premiums.

That rule is asserted on 400,000 simulated price paths per product in the model, in every one of the 446 contract tests, and across 500 randomized multi-user weeks.

## How a week runs

```mermaid
sequenceDiagram
    actor U as You
    participant T as Strata terminal
    participant V as Vault (Base)
    participant K as Keeper (anyone)
    participant C as Chainlink feed
    U->>T: pick a stock and a layer
    T->>V: quote (Black-Scholes onchain for notes)
    U->>V: approve, then deposit
    K->>V: startEpoch() locks today's price
    Note over V: one week passes
    C-->>K: first price published after expiry
    K->>V: settle(roundId), contract proves it is the first round
    K->>V: processNotes() counts what notes are owed
    U->>V: redeem / claim from Positions
    V-->>U: stock and USDC, split by the rule above
```

```mermaid
stateDiagram-v2
    [*] --> Open: deposits and withdrawals
    Open --> Live: startEpoch() at the live Chainlink price
    Live --> Live: notes bought, priced by Black-Scholes
    Live --> Settled: settle() with the first price after expiry
    Live --> Settled: emergencyUnwind() if the feed is dead for 14 days
    Settled --> Finalized: processNotes() counts note payouts
    Finalized --> [*]: everyone claims, writers can roll into next week
```

## Choices, and what each one costs

| Choice | Why | What it gives up |
|---|---|---|
| **Fully collateralized, no lending** | No liquidations, no bad debt, no dependence on anyone's solvency | Capital efficiency. A writer's stock is locked even if the note expires worthless. |
| **Weekly epochs** | One price in, one price out. Every payoff is exact and testable. | You can't enter or leave mid-week (but tranche receipts and notes are tokens you can sell) |
| **Price by formula, not auction** | Anyone can buy any time, and anyone can check the price | The formula needs a volatility input, set per stock for now |
| **First Chainlink round after expiry** | Nobody, including the keeper, can pick a favourable price | Settlement waits for the feed to publish |
| **Notes as ERC-721, tranches as ERC-1155** | Positions are transferable and visible in any wallet, and other protocols can build on them | None worth noting |
| **Batched note processing** | `processNotes(e, maxCount)` counts payouts in chunks, so no week can grow too big to settle | Settlement can take more than one transaction in a busy week |
| **Anyone can run the keeper** | No single operator can stall the protocol | Someone has to pay a little gas each week (an hourly GitHub Action does it by default) |
| **14-day emergency unwind** | If a feed dies, nobody's money is stuck | Funds wait two weeks before returning at the start price |

## Built for Base

- **Base Account sign-in.** The terminal connects with Base Account first, so a new user signs with a passkey instead of installing anything. Injected wallets work too.
- **Builder Codes on every transaction.** Each write carries an ERC-8021 attribution suffix, so Strata's onchain activity is credited to it.
- **Native to Coinbase tokenized stocks.** The B20 tokens use 8 decimals and their Chainlink feeds report NAV per token with the share multiplier included. Strata handles both directly, and the conversion is tested against 6- and 18-decimal tokens too.
- **Cheap enough for onchain options pricing.** A full Black-Scholes call costs about 35k to 55k gas as a standalone call, a fraction of a cent on Base.

## Supported stocks

| Stock | Token | Base vol | | Stock | Token | Base vol |
|---|---|---|---|---|---|---|
| NVIDIA | NVDAc | 50% | | Strategy | MSTRc | 85% |
| Alphabet | GOOGLc | 32% | | Sandisk | SNDKc | 70% |
| Meta | METAc | 40% | | Anthropic | ANTc | 55% |
| SpaceX | SPCXc | 60% | | Microsoft | MSFTc | 26% |
| Tesla | TSLAc | 65% | | Circle | CRCLc | 80% |
| Amazon | AMZNc | 33% | | Intel | INTCc | 55% |
| Apple | AAPLc | 27% | | | | |

Each stock gets its own tranche vault and its own note market. Base vol is the starting point for note pricing, before the utilization markup.

## Parameters

| Parameter | Value | Set by |
|---|---|---|
| Epoch length | 7 days | Owner, for future weeks |
| Senior share cap | 75% | Owner, for future weeks |
| Senior rate | 5% to 12.5% APR on the curve above | Owner, for future weeks |
| Note floor | 90% to 99% | Owner |
| Note strike | spot to +50% | Owner |
| Participation cap | 5x | Owner |
| Vol markup | 0.6 × utilization² | Owner |
| Risk-free rate | 4.5% | Owner |
| Autocall trigger | +5% at settlement | Owner, for future weeks |
| Protocol fee | 5% of note premium | Owner |
| Latest note purchase | 1 day before expiry | Owner |
| Max price age at start | 26 hours (covers weekends) | Owner |
| Emergency unwind | 14 days after expiry | Fixed in code |

## Inside the repo

| Path | What it is |
|---|---|
| [`contracts/contracts/StrataTranche.sol`](contracts/contracts/StrataTranche.sol) | Senior and junior vault per stock, with ERC-1155 receipts |
| [`contracts/contracts/StrataMarket.sol`](contracts/contracts/StrataMarket.sol) | Protected notes (ERC-721) and the covered-call yield pool with autocall and rolling |
| [`contracts/contracts/lib/StrataBS.sol`](contracts/contracts/lib/StrataBS.sol) | Black-Scholes and the normal CDF in 18-decimal fixed point |
| [`contracts/contracts/lib/StrataOracle.sol`](contracts/contracts/lib/StrataOracle.sol) | Chainlink reads with staleness checks and first-round-after-expiry proof |
| [`contracts/deploy/`](contracts/deploy) | Deploy and keeper scripts that need only `ethers`, so they run from a phone in Termux |
| [`.github/workflows/keeper.yml`](.github/workflows/keeper.yml) | Runs the keeper every hour |
| [`app/`](app) | The site (`/`) and the trading terminal (`/app`) |
| [`math/`](math) | The Python model behind every number, plus [`MATH.md`](MATH.md), which walks through the maths |

### Contract interface

**`StrataTranche`** (one per stock)

| Function | Who | Does |
|---|---|---|
| `deposit(senior, amount)` / `withdraw(senior, amount)` | Anyone | Join or leave next week's vault |
| `couponFor(senior, junior)` | View | Senior APR for a given mix |
| `startEpoch()` | Anyone | Locks the week at the live price |
| `settle(e, roundId)` | Anyone | Settles with the proven first round after expiry |
| `emergencyUnwind(e)` | Anyone | Returns funds at the start price, 14 days after a dead feed |
| `redeem(e, senior, amount)` | Holder | Burns receipts for the settled payout |

**`StrataMarket`** (one per stock)

| Function | Who | Does |
|---|---|---|
| `quote(usdcIn, floor, strike)` | View | Volatility, call price, participation and tokens to lock |
| `buyNote(usdcIn, floor, strike, minParticipation)` | Anyone | Mints a note NFT, locks writer stock, pays the premium |
| `claimNote(noteId)` | Note owner | Floor in USDC plus any stock owed |
| `depositWriter(amount)` / `withdrawWriter(amount)` | Anyone | Join or leave next week's yield pool |
| `claimWriter(e, roll)` | Writer | Takes stock and premium, or rolls into next week (not after an autocall) |
| `startEpoch()` / `settle(e, roundId)` / `processNotes(e, maxCount)` | Anyone | Runs the week |
| `notesOf(owner)` / `notePayout(noteId)` / `isAutocalled(e)` | View | Positions and outcomes |

## The terminal

<p align="center"><img src="docs/terminal.webp" alt="Strata terminal showing AAPL autocall yield with a layered payoff chart and order ticket" width="100%" /></p>

Pick a stock and a layer, then drag across the chart to see exactly what you'd get at any Friday price. Prices stream live from the Chainlink feeds on Base mainnet. The ticket shows the onchain quote and the Greeks before you sign. **Positions** lists everything you hold, what it's worth now, how far each one is from losing, and a button to redeem, claim or roll.

<p align="center"><img src="docs/positions.webp" alt="Positions screen with tranche, note and yield positions and their status" width="100%" /></p>

## Proof

```
446 passing (13s)
```

| Suite | Tests | What it proves |
|---|---|---|
| Black-Scholes onchain | 182 | 144 scipy reference cases (worst error 1.4e-7), CDF symmetry and known values, intrinsic value at expiry, no-arbitrage bounds, prices moving the right way |
| Tranche settlement grid | 50 | 5 senior shares × 10 price moves (−90% to +150%): value conserved to the unit, senior payout exact |
| Tranche behaviour | 32 | Caps, withdrawals, start and settle guards, emergency unwind, tradable receipts, pro rata splits, admin rights |
| Note and yield grid | 72 | 4 floors × 3 strikes × 6 moves: floor always paid, stock payout exact, vault emptied, fee exactly 5% |
| Note and yield behaviour | 46 | Every rejected purchase, notes as NFTs, batched counting, autocall exactly at +5%, rolling, 6- and 18-decimal tokens |
| Oracle | 9 | Scaling, stale and zero prices, first round after expiry, cherry-picked rounds rejected |
| Randomized stress | 40 | Random multi-user weeks; nothing created or lost (soaked to 500 weeks) |
| Lifecycles | 15 | Full weeks end to end |

**End to end through the real UI** (local chain, test wallet): deposited junior, senior and yield, bought a $1,000 note, let a week pass with NVDA up 8%, settled with the keeper, then redeemed and claimed all four positions from the Positions screen. Both vaults ended at exactly zero, and the only value retained was the 2.50 USDC protocol fee.

## Risks, plainly

- **Smart contract risk.** The contracts are heavily tested but not audited. Treat every deposit as experimental.
- **Oracle risk.** A wrong Chainlink price settles a week wrongly. A dead one triggers the 14-day unwind at the start price.
- **Token risk.** Strata inherits whatever risk the tokenized stock carries, including its redemption into the real share.
- **Pricing risk.** Volatility is set per stock by the owner. Set too low, notes are cheap and writers are underpaid; set too high, notes are expensive. Either way the vault stays fully collateralized.
- **Gap risk for juniors and writers.** Settlement is weekly, so a large move inside a week lands in one step.
- **Owner key.** The owner can change terms for future weeks and purchases, but has no function that moves deposits or changes a live week.

| Who | Trusted to | Worst case if they misbehave |
|---|---|---|
| **Owner** | Set volatility, caps, fees and terms for future weeks | Bad prices for new notes or caps set too low. Cannot move deposits or change a live week. |
| **Keeper** | Start and settle weeks on time | A late settlement. Anyone can step in and run it. |
| **Chainlink** | Publish the stock's price | A wrong settlement, or a 14-day unwind if the feed dies |
| **Coinbase tokenized stocks** | Stay redeemable for the real share | Strata inherits the token's own risk |

## Where it goes next

- **Volatility from the market.** Derive each stock's base vol from its own realized moves onchain instead of an owner setting.
- **Deposit with USDC everywhere.** Swap into the stock token inside the deposit, so tranches and yield take USDC too.
- **A timelock on the owner**, then governance over parameters.
- **More layers from the same parts.** Buffered notes, reverse convertibles and baskets across several stocks all reuse the same vault, pricer and settlement.
- **Secondary markets for positions.** Notes and tranche receipts are already tokens. A venue to trade them mid-week turns a weekly product into a continuous one.

## Run it yourself

```bash
# contracts: compile and run all 446 tests
cd contracts && npm install && npx hardhat test

# deploy to Base (works from a phone: needs only node and ethers)
NETWORK=base PK=<deploy key> TREASURY=<fee address> STOCKS=NVDAc,TSLAc CAP_TOKENS=50 node deploy/deploy.js

# keep weeks moving (safe to run any time, by anyone)
NETWORK=base PK=<keeper key> node deploy/keeper.js

# site and terminal
cd app && npm install && cp .env.example .env   # paste VITE_DEPLOYMENTS and your Builder Code
npm run dev                                    # site at /, terminal at /app/
```

## Where to check each claim

| Claim | Where it's enforced |
|---|---|
| Payouts always add up to the vault | `_settle`, `seniorPayout`, `redeem` in [`StrataTranche.sol`](contracts/contracts/StrataTranche.sol); `notePayout`, `processNotes`, `claimWriter` in [`StrataMarket.sol`](contracts/contracts/StrataMarket.sol) |
| A note's floor is held in the vault | `buyNote` keeps the floor as USDC; `notePayout` returns it first |
| Every call is fully covered | `buyNote` reverts with `NotEnoughCollateral` when the pool can't lock enough stock |
| Notes are priced at post-trade utilization | `quote()` in [`StrataMarket.sol`](contracts/contracts/StrataMarket.sol) |
| Settlement uses the first price after expiry | `settlement()` in [`StrataOracle.sol`](contracts/contracts/lib/StrataOracle.sol) |
| Seniors can't crowd out juniors | `deposit` rejects senior above 75% of the vault (`TooMuchSenior`) |
| The owner can't touch deposits | No owner function moves tokens; see `setParams`, `setPricing`, `setLimits` |
| Prices are Black-Scholes | `call()` in [`StrataBS.sol`](contracts/contracts/lib/StrataBS.sol), tested against scipy in [`test/bs.test.js`](contracts/test/bs.test.js) |

---

<p align="center"><b>Every stock, in layers.</b><br/>Experimental and unaudited. Not available to US persons. Nothing here is investment advice.</p>
