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
- **Network:** Base. Contracts are tested and ready; the mainnet deploy is next.
- **Stocks:** the 13 Coinbase tokenized stocks that have Chainlink price feeds on Base

<p align="center"><img src="app/public/scenes/hero.webp" alt="A layered rock shaped like a rising stock chart. One character rides the rising top, one mines coins off the crust, one guards coins on the bottom layer." width="100%" /></p>

---

## Start with one person and one stock

Ada holds **$1,000 of NVDA** as a tokenized stock on Base. Owning it gives her exactly one deal: she gets every dollar of the climb and eats every dollar of the drop. But that's rarely what she actually wants.

**Some weeks she's nervous.** She thinks NVDA could run, but a 20% drop would hurt more than she can stomach. She wants the upside with a floor under her. In traditional finance that product exists. It's called a principal-protected note, and banks sell it to their wealthy clients, with large minimums and the fees baked in where you can't see them. Ada can't buy one.

**Some weeks she's confident.** She wants more NVDA than her $1,000 buys. Her options are perps, which charge funding every hour and can liquidate her on a single bad candle, or borrowing, which can do the same.

**Some weeks she just holds.** Her NVDA sits there doing nothing. She'd happily give up some upside in exchange for income.

Tokenized stocks made NVDA programmable. But today the only things you can do with it are hold it, trade it, or borrow against it. **Strata does the rest.** It takes one tokenized stock and cuts it into layers, the way geology cuts rock: each layer has a different risk, a different reward, and a different owner.

## The three layers

| Layer | Product | You deposit | You get | Your worst case |
|---|---|---|---|---|
| **Floor** | **Protected note** | USDC | A floor you pick (90 to 99% of your USDC back, guaranteed), plus a share of the stock's climb past a strike you pick | You lose the gap between 100% and your floor. Nothing more. |
| **Floor / Upside** | **Tranches** | The stock token | **Senior:** a fixed rate, paid first. **Junior:** leveraged exposure to the stock, with no funding payments and no liquidation | **Senior:** only loses after a deep drop (about 40% at a 60% senior share). **Junior:** can go to zero, and knows exactly where. |
| **Crust** | **Autocall yield** | The stock token | Weekly premium in USDC, paid by note buyers. If the stock closes a week up 5% or more, you're paid out automatically | Like holding the stock, minus upside above +5% in a strong week |

The layers fit together. **Note buyers' premiums are what yield depositors earn.** **Juniors pay seniors their fixed rate in exchange for leverage.** Every promise one side gets is paid for by the other side, and nobody else.

## One week in Strata, with real numbers

Everyone deposits on Monday. NVDA is at $150. All numbers below come from the same formulas the contracts run ([`math/strata_math.py`](math/strata_math.py), using NVDA's 50% base volatility).

| Who | Deposits | Terms locked on Monday |
|---|---|---|
| Senior | $600 of NVDA | 9.8% APR, paid before the junior gets anything |
| Junior | $400 of NVDA | 2.5x NVDA exposure (the vault is $1,000, the junior put in $400) |
| Note buyer | $1,000 USDC | 95% floor, +5% strike, about 435% participation above the strike |
| Yield depositor | 20 NVDA ($3,000) | About 0.87% premium on the whole deposit this week (60% of the pool backing notes) |

On Friday the week settles at the first Chainlink price after expiry. Here's how three different Fridays play out:

| Who | NVDA **+8%** | NVDA **flat** | NVDA **−20%** |
|---|---|---|---|
| Senior | **+0.19%** (a week of 9.8% APR) | **+0.19%** | **+0.19%**, untouched |
| Junior | **+19.7%** | −0.3% | −50.3% |
| Note buyer | **+8.1%** ($950 back plus 0.81 NVDA) | −5.0% (the floor) | **−5.0%** (the floor) |
| Yield depositor | +7.1% (autocalled, paid out) | **+0.87%** | −19.1% |
| Just holding NVDA | +8% | 0% | −20% |

Read it across. The **senior** made the same small, safe return in all three worlds. The **junior** got 2.5x the move, both ways. The **note buyer** got nearly all of the +8% week, but lost only 5% in the −20% week. The **yield depositor** earned premium in the quiet week and gave up some upside in the strong one. Same stock, same week, four different outcomes, because each person chose a different layer.

The senior only starts losing when NVDA falls about 40% in a week. At −45%, the junior is wiped out and the senior gets back $550 of their $600.

## Where the money is, at every moment

Strata never lends, never borrows, and never liquidates. Every vault holds **all** the collateral for its worst case from the moment a position opens:

1. **Deposits sit in the vault.** Stock tokens for tranches and yield, USDC for notes.
2. **A note's floor never leaves the vault.** Your 95% stays there as USDC until you claim it.
3. **Every call a note buys is covered 1:1 by stock in the yield pool.** If the pool can't cover a note, the purchase is refused.
4. **At settlement, payouts are a pure split of what's in the vault.** The rule the contracts enforce, at every possible price:

> **paid to side A + paid to side B + protocol fee = what's in the vault**

5. **Claims pay out the split.** Nothing is created and nothing goes missing. The only thing Strata keeps is a 5% cut of note premiums.

That rule is checked on 400,000 simulated price paths per product, on every one of 446 contract tests, and on 500 randomized multi-user weeks.

## How it works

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

**Three details that matter:**

- **Settlement can't be gamed.** Anyone can settle a week, but they must name the Chainlink round, and the contract checks that the round before it was published *before* expiry. So the round has to be the very first one after expiry, and nobody can wait for a better price.
- **Notes are priced in the contract.** [`StrataBS.sol`](contracts/contracts/lib/StrataBS.sol) runs Black-Scholes in 18-decimal fixed point. It lands within 1.4e-7 of scipy across 144 reference cases and costs 35k to 55k gas, a fraction of a cent on Base.
- **Volatility rises as the pool fills.** Implied vol is `sigmaBase × (1 + 0.6 × utilization²)`. A busy pool quotes higher, which pays writers more and stops one buyer draining the pool cheaply.

## Inside the repo

| Path | What it is |
|---|---|
| [`contracts/contracts/StrataTranche.sol`](contracts/contracts/StrataTranche.sol) | Senior and junior vault per stock. Receipts are ERC-1155, so tranches can be traded before settlement |
| [`contracts/contracts/StrataMarket.sol`](contracts/contracts/StrataMarket.sol) | Protected notes (ERC-721) and the covered-call yield pool with autocall and rolling |
| [`contracts/contracts/lib/StrataBS.sol`](contracts/contracts/lib/StrataBS.sol) | Black-Scholes and the normal CDF, onchain |
| [`contracts/contracts/lib/StrataOracle.sol`](contracts/contracts/lib/StrataOracle.sol) | Chainlink reads with staleness checks and first-round-after-expiry proof |
| [`contracts/deploy/`](contracts/deploy) | Deploy and keeper scripts that need only `ethers`, so they run on a phone in Termux |
| [`.github/workflows/keeper.yml`](.github/workflows/keeper.yml) | Runs the keeper every hour |
| [`app/`](app) | The site (`/`) and the trading terminal (`/app`): live Chainlink prices, payoff charts drawn as rock layers, Greeks, Positions |
| [`math/`](math) | The Python model behind every number, and [`MATH.md`](MATH.md), which walks through the maths |

## The terminal

<p align="center"><img src="docs/terminal.webp" alt="Strata terminal showing AAPL autocall yield with a layered payoff chart and order ticket" width="100%" /></p>

Pick a stock, pick a layer, and drag across the chart to see exactly what you'd get at any price on Friday. The ticket shows your terms before you sign. **Positions** lists everything you hold, what it's worth now, how far each one is from losing, and a button to redeem, claim or roll.

<p align="center"><img src="docs/positions.webp" alt="Positions screen with tranche, note and yield positions and their status" width="100%" /></p>

## Proof

```
446 passing (13s)
```

| Suite | Tests | What it proves |
|---|---|---|
| Black-Scholes onchain | 182 | Every scipy reference case, CDF symmetry and known values, intrinsic value at expiry, no-arbitrage bounds, prices moving the right way |
| Tranche settlement grid | 50 | 5 senior shares × 10 price moves (−90% to +150%): value conserved to the unit, senior payout exact |
| Tranche behaviour | 32 | Caps, withdrawals, start and settle guards, emergency unwind, tradable receipts, pro rata splits, admin rights |
| Note and yield grid | 72 | 4 floors × 3 strikes × 6 moves: floor always paid, stock payout exact, vault emptied, fee exactly 5% |
| Note and yield behaviour | 46 | Every rejected purchase, notes as NFTs, batched counting, autocall exactly at +5%, rolling, 6- and 18-decimal tokens |
| Oracle | 9 | Scaling, stale and zero prices, first round after expiry, cherry-picked rounds rejected |
| Randomized stress | 40 | Random multi-user weeks; nothing created or lost (soaked to 500 weeks) |
| Lifecycles | 15 | Full weeks end to end |

**End to end through the real UI** (local chain, test wallet): deposited junior, senior and yield, bought a $1,000 note, let a week pass with NVDA up 8%, settled with the keeper, then redeemed and claimed all four positions from the Positions screen. Both vaults ended at exactly zero, and the only value retained was the 2.50 USDC protocol fee.

## What works today, and what doesn't yet

| Works | Not yet |
|---|---|
| All three products, contracts and UI | Mainnet deploy (scripts ready, waiting on funding) |
| Live Chainlink prices for 13 stocks | Real-wallet test of Base Account signing |
| Onchain Black-Scholes pricing | Depositing USDC straight into tranches and yield (today you need the stock token; swap-and-deposit is next) |
| Trustless settlement and emergency unwind | A pause switch and a US geo-block in the app |
| Positions with redeem, claim and roll | Volatility updated automatically (today the owner sets it per stock) |
| Hourly keeper that anyone can run | An outside audit |

## What you're trusting

| Who | Trusted to | Worst case if they misbehave | Later |
|---|---|---|---|
| **Owner** (deploy wallet) | Set volatility, caps, fees and terms for **future** purchases and weeks | Bad prices for new notes, or caps set too low. The owner **cannot** move anyone's deposits or change a live week's terms. | A timelock, then governance |
| **Keeper** | Start and settle weeks on time | A late settlement. Anyone can run the keeper, so one that stops can be replaced instantly. | Already permissionless |
| **Chainlink** | Publish the stock's price | A wrong price settles a week wrongly. If the feed dies, a 14-day emergency unwind returns everyone's funds at the start price. | Price sanity bounds |
| **Coinbase tokenized stocks** | Stay redeemable for the real share | Strata inherits the token's own risk | None, it's the underlying |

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
| A note's floor is guaranteed | `buyNote` keeps the floor in the vault; `notePayout` returns it first |
| Every call is fully covered | `buyNote` reverts with `NotEnoughCollateral` when the pool can't lock enough stock |
| Settlement uses the first price after expiry | `settlement()` in [`StrataOracle.sol`](contracts/contracts/lib/StrataOracle.sol) |
| Seniors can't be crowded out | `deposit` rejects senior above 75% of the vault (`TooMuchSenior`) |
| The owner can't touch deposits | No owner function moves tokens; see `setParams`, `setPricing`, `setLimits` |
| Prices are Black-Scholes | `call()` in [`StrataBS.sol`](contracts/contracts/lib/StrataBS.sol), tested against scipy in [`test/bs.test.js`](contracts/test/bs.test.js) |

---

<p align="center"><b>Every stock, in layers.</b><br/>Experimental and unaudited. Not available to US persons. Nothing here is investment advice.</p>
