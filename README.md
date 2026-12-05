# Strata

Structured products on tokenized stocks, built on Base by Favour ([@Favour_D_Crier](https://x.com/Favour_D_Crier)) for Base's Stocks Maxxing Season.

Strata takes a Coinbase tokenized stock (NVDA, TSLA, AAPL and the rest of the 13 with Chainlink feeds) and turns it into three products:

- **Tranches.** Split one stock into a senior side that earns a fixed rate and a junior side that gets leveraged upside. The senior side only loses after a large drop (about 40% when seniors are 60% of the vault).
- **Protected note.** Deposit USDC, keep a floor of 90% to 99%, and take the stock's upside past a strike you choose. A 95% floor with a +5% strike buys more than 100% participation over 30 days.
- **Autocall yield.** Deposit stock and earn weekly premium from note buyers. After a week that closes 5% or more up, the position exits on its own.

Every vault is fully collateralized: payouts to both sides always add up to what is in the vault, at every price. There are no loans, no liquidations and no outside options desk. Note buyers' premiums are the yield depositors' income.

## How it is built

| Part | What it does |
|---|---|
| `contracts/StrataTranche.sol` | Senior/junior vault per stock. ERC-1155 tranche receipts that can be traded. |
| `contracts/StrataMarket.sol` | Protected notes (ERC-721) and the covered-call writer pool with autocall. |
| `contracts/lib/StrataBS.sol` | Black-Scholes in fixed point, onchain. Within 1.4e-7 of scipy across 144 cases. |
| `contracts/lib/StrataOracle.sol` | Chainlink settlement that only accepts the first round after expiry. |
| `contracts/scripts/keeper.js` | Settles, processes notes and starts epochs. Runs hourly from GitHub Actions. Anyone can run it. |
| `app/` | The trading terminal: live Chainlink prices, payoff charts drawn as rock layers, Greeks. |
| `math/` | The Python model behind every number, simulated over 400k price paths per product. See [MATH.md](MATH.md). |

## Run it

```bash
# contracts
cd contracts && npm install && npx hardhat test

# deploy without Hardhat (works on a phone in Termux; mainnet uses the real Coinbase stock tokens and Chainlink feeds)
NETWORK=base PK=<deploy key> TREASURY=<fee address> STOCKS=NVDAc,TSLAc node deploy/deploy.js

# app
cd app && npm install && cp .env.example .env   # paste VITE_DEPLOYMENTS + your Builder Code
npm run dev
```

## Status

Experimental and unaudited. Deposits are capped per epoch. Not available to US persons. Tokenized stocks are only available to eligible users outside the US.
