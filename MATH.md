# Strata: the math

Strata turns one tokenized stock into structured products on Base. It runs two markets and offers three products. Every vault holds the full collateral for its worst case. Nothing is borrowed, nothing gets liquidated, and no outside options desk is needed. One check runs for every product, at every possible price:

> **payout to side A + payout to side B (+ protocol fee) = assets in the vault**

`math/strata_math.py` simulates 400,000 price paths per product and asserts this identity on every path. It also asserts that no payout is ever negative and that every protected floor holds.

![payoffs](math/payoffs.png)

---

## Market A: Tranche Vault (Senior / Junior)

Both sides deposit into one vault that holds a single stock token (deposits in USDC are swapped into the stock on the way in).

| Symbol | Meaning |
|---|---|
| S, J | Senior and junior deposits, USD at entry |
| u = S/(S+J) | Senior share, capped at **75%** |
| c(u) | Senior APR = 4.5% benchmark + 0.5% + 7.5%·(u/0.75)² → **5.0% to 12.5%** |
| τ | Epoch length in years |
| r = P_T / P_0 | Stock move, settled from the Chainlink feed |

**Settlement**

```
D      = S · (1 + c(u)·τ)        senior claim, fixed in USD
V      = (S + J) · r             vault value at settlement
senior = min(D, V)
junior = V − senior
```

Both sides are paid in stock tokens at P_T. Senior can swap to USDC in one click.

**What each side gets**
- **Junior leverage** is (S+J)/J: 2x at a 50% senior share, 4x at 75%.
- **Senior starts losing only after a drop of** 1 − D/(S+J): about 50% at a 50% senior share, 40% at 60%, 24% at 75% (30-day epoch).
- **Pricing.** Senior is long a bond and short (S+J) puts struck at D/(S+J). At 45% vol, the fair credit spread for that put is 0.0% to 0.9% APR. Strata pays seniors 3.8% to 8.0% over the benchmark. The difference is the funding rate junior pays for leverage. The rate rises with senior share, which is what keeps the vault balanced.

| Senior share | Senior APR | Junior leverage | Senior loses after a drop of | P(senior loss, 30d) |
|---|---|---|---|---|
| 50% | 8.3% | 2.0x | 49.7% | ~0% |
| 60% | 9.8% | 2.5x | 39.5% | 0.01% |
| 75% | 12.5% | 4.0x | 24.2% | 1.8% |

---

## Market B: Protected Note ⇄ Autocall Yield

These are two sides of a single market. Note buyers buy covered calls, and Yield depositors write them. **The note buyers' premiums are the yield depositors' income.** No outside counterparty is needed.

### Protected Note (buyer side)
The buyer deposits N USDC and picks a floor φ (90% to 99%), a strike k (≥ 100% of spot) and a tenor.

```
σ_imp  = σ_base · (1 + 0.6·util²)               implied vol rises as the pool fills
C      = BlackScholesCall(k, σ_imp, τ, r_f)      price per $1 of stock
p      = (1 − φ) / C                             upside participation
q      = p · N / P_0                             call notional in tokens, locked 1:1 from the pool
buyer  = φ·N (USDC)  +  q · max(0, P_T − kP_0) / P_T (tokens)
writer = (1 − φ)·N·(1 − fee) (USDC)  +  remaining locked tokens
```

The buyer can never get back less than φ·N, because that USDC never leaves the vault. The call is always covered: the most the buyer can receive is q tokens, and q tokens are locked.

**What the math lets you sell**

| Tenor | Floor | Strike | Upside participation |
|---|---|---|---|
| 7d | 95% | +0% | 155% |
| 7d | 97% | +5% | 219% |
| 30d | 95% | +0% | 74% |
| 30d | 95% | +5% | 107% |
| 30d | 99% | +5% | 21% |

**The fix to the original pitch.** "$900 grows to $1,000 in a year" needs an 11.1% risk-free APR. The real USDC benchmark is about 4.5%, which leaves about $44 per $1,000 to buy calls, not $100. 100% protection only works over long tenors and with thin upside. Strata lets the buyer trade a small, known floor (95% to 99%) for real participation, and it prices that trade honestly.

### Autocall Yield (writer side)
Stock holders deposit tokens into the writer pool. Each weekly epoch, the pool sells covered calls to note buyers and collects the premium in USDC.

- **Autocall.** If the stock closes an epoch at or above the barrier (default +5%), the position stops rolling and pays out: premiums plus tokens, with a one-click swap to USDC. Otherwise it rolls into the next week.
- **Writer edge.** The pool quotes σ_imp, which sits above the realized vol thanks to the utilization markup. At 50% base vol and 45% realized vol, writers make +0.5% per week per $ locked (7d, at the money). This is the volatility risk premium that options desks earn.
- **Simulated 12 weeks** (60% utilization): 1.45% premium per week on locked collateral, 94% of positions autocall within 12 weeks, and +1.6% over simply holding the stock along the same path.

**Writer risk, stated plainly.** If realized vol runs above implied vol, writers lose upside they would have kept by just holding. The utilization curve and a vol floor per stock limit this.

---

## Shared machinery

- **Oracle.** One Chainlink V3 feed per stock (8 decimals, total-return, so corporate actions cause no jumps). To settle an epoch, a keeper submits the first round whose `updatedAt ≥ expiry`. The contract checks that the round before it was earlier than expiry, so settlement is trustless and can't be cherry-picked.
- **Market hours.** Feeds hold their last value when the market is closed. Epochs expire at Friday 16:00 ET, after the close.
- **Black-Scholes onchain.** `StrataBS.sol` computes the call price in 18-decimal fixed point (ln, exp and sqrt, with a normal CDF good to 1e-7) so quotes are checkable onchain. The Greeks are computed off-chain and shown in the terminal.
- **Parameters per stock.** σ_base (set from 30-day realized vol, with a floor), the utilization markup, the fee and the caps.
- **Limits.** Deposit caps per vault during the competition, US users blocked, everything labeled experimental.
