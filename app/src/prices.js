import { createPublicClient, http, parseAbi } from 'viem'
import { base } from 'viem/chains'
import stocks from './stocks.json'

const mainnet = createPublicClient({ chain: base, transport: http() })
const feedAbi = parseAbi(['function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)'])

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
