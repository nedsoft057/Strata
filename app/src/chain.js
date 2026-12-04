import { http, createConfig } from 'wagmi'
import { base, baseSepolia } from 'wagmi/chains'
import { baseAccount } from 'wagmi/connectors/baseAccount'
import { injected } from 'wagmi/connectors/injected'
import { createPublicClient, parseAbi } from 'viem'
import { Attribution } from 'ox/erc8021'
import stocks from './stocks.json'

// Register at base.dev and paste the code here so every Strata tx is attributed.
export const BUILDER_CODE = import.meta.env.VITE_BUILDER_CODE || 'strata'
export const DATA_SUFFIX = Attribution.toDataSuffix({ codes: [BUILDER_CODE] })

export const config = createConfig({
  chains: [base, baseSepolia],
  connectors: [baseAccount({ appName: 'Strata' }), injected()],
  transports: { [base.id]: http(), [baseSepolia.id]: http() },
})

export const mainnet = createPublicClient({ chain: base, transport: http() })

// Filled in by contracts/scripts/deploy.js output (per stock symbol).
export const DEPLOYMENTS = JSON.parse(import.meta.env.VITE_DEPLOYMENTS || '{}')
export const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'

export const feedAbi = parseAbi([
  'function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)',
])
export const erc20Abi = parseAbi([
  'function approve(address,uint256) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
])
export const trancheAbi = parseAbi([
  'function deposit(bool senior, uint256 amount)',
  'function currentEpoch() view returns (uint256)',
  'function couponFor(uint256 senior, uint256 junior) view returns (uint256)',
])
export const marketAbi = parseAbi([
  'function depositWriter(uint256 amount)',
  'function buyNote(uint256 usdcIn, uint256 floorFrac, uint256 strikeFrac, uint256 minParticipation) returns (uint256)',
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
