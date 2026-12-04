import { http, createConfig } from 'wagmi'
import { base, baseSepolia } from 'wagmi/chains'
import { baseAccount } from 'wagmi/connectors/baseAccount'
import { injected } from 'wagmi/connectors/injected'
import { mock } from 'wagmi/connectors/mock'
import { createPublicClient, defineChain, parseAbi } from 'viem'
import { Attribution } from 'ox/erc8021'
import stocks from './stocks.json'

// Register at base.dev and paste the code here so every Strata tx is attributed.
export const BUILDER_CODE = import.meta.env.VITE_BUILDER_CODE || 'strata'
export const DATA_SUFFIX = Attribution.toDataSuffix({ codes: [BUILDER_CODE] })

const local = defineChain({
  id: 31337, name: 'Local', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } },
})
/** The chain the Strata vaults live on: base (default), baseSepolia, or local. */
export const CHAIN = { base, baseSepolia, local }[import.meta.env.VITE_CHAIN || 'base']

const MOCK = import.meta.env.VITE_MOCK_ACCOUNT // dev only: fake wallet for screenshots
export const config = createConfig({
  chains: [CHAIN],
  connectors: MOCK
    ? [mock({ accounts: [MOCK], features: { reconnect: true } })]
    : [baseAccount({ appName: 'Strata' }), injected()],
  transports: { [CHAIN.id]: http() },
})

export const mainnet = createPublicClient({ chain: base, transport: http() })
export const vaultClient = createPublicClient({ chain: CHAIN, transport: http() })

// Filled in by contracts/scripts/deploy.js output (per stock symbol).
export const DEPLOYMENTS = JSON.parse(import.meta.env.VITE_DEPLOYMENTS || '{}')
export const USDC = Object.values(DEPLOYMENTS)[0]?.usdc || '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'

export const feedAbi = parseAbi([
  'function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)',
])
export const erc20Abi = parseAbi([
  'function approve(address,uint256) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
])
export const trancheAbi = parseAbi([
  'function deposit(bool senior, uint256 amount)',
  'function withdraw(bool senior, uint256 amount)',
  'function redeem(uint256 e, bool senior, uint256 amount) returns (uint256)',
  'function currentEpoch() view returns (uint256)',
  'function epochs(uint256) view returns (uint256 senior, uint256 junior, uint256 p0, uint256 pT, uint256 coupon, uint256 seniorOut, uint64 start, uint64 expiry, bool settled)',
  'function balanceOf(address, uint256) view returns (uint256)',
])
export const marketAbi = parseAbi([
  'function depositWriter(uint256 amount)',
  'function withdrawWriter(uint256 amount)',
  'function claimWriter(uint256 e, bool roll) returns (uint256, uint256)',
  'function buyNote(uint256 usdcIn, uint256 floorFrac, uint256 strikeFrac, uint256 minParticipation) returns (uint256)',
  'function claimNote(uint256 noteId) returns (uint256, uint256)',
  'function processNotes(uint256 e, uint256 maxCount)',
  'function currentEpoch() view returns (uint256)',
  'function epochs(uint256) view returns (uint256 writerTokens, uint256 lockedTokens, uint256 premium, uint256 paidTokens, uint256 p0, uint256 pT, uint64 start, uint64 expiry, bool settled, bool finalized, uint32 processed)',
  'function writerDeposit(uint256, address) view returns (uint256)',
  'function notesOf(address) view returns (uint256[])',
  'function notes(uint256) view returns (uint64 epoch, uint256 floor, uint256 tokens, uint256 strike, uint256 deposit)',
  'function notePayout(uint256) view returns (uint256 usdcOut, uint256 tokensOut)',
  'function isAutocalled(uint256) view returns (bool)',
  'function quote(uint256 usdcIn, uint256 floorFrac, uint256 strikeFrac) view returns ((uint256 sigma, uint256 callPrice, uint256 participation, uint256 tokens, uint256 available))',
])

/** Live NAV for every stock with a Chainlink feed, straight from Base mainnet. */
export async function readPrices() {
  const res = await mainnet.multicall({
    contracts: stocks.map((s) => ({ address: s.feed, abi: feedAbi, functionName: 'latestRoundData' })),
    allowFailure: true,
  })
  const out = {}
  res.forEach((r, i) => {
    if (r.status === 'success') out[stocks[i].symbol] = { price: Number(r.result[1]) / 1e8, updatedAt: Number(r.result[3]) }
  })
  return out
}

export { stocks }
