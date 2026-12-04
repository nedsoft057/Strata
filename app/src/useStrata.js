import { useWriteContract } from 'wagmi'
import { CHAIN, DATA_SUFFIX, vaultClient, erc20Abi } from './chain.js'

/** Sends Strata transactions with the Builder Code attached and waits for each to land. */
export function useStrata() {
  const { writeContractAsync } = useWriteContract()
  const send = async (address, abi, functionName, args) => {
    const hash = await writeContractAsync({ address, abi, functionName, args, chainId: CHAIN.id, dataSuffix: DATA_SUFFIX })
    const r = await vaultClient.waitForTransactionReceipt({ hash })
    if (r.status !== 'success') throw new Error('Transaction reverted')
    return r
  }
  return {
    send,
    /** Approve `token` for `amount`, wait for it, then call the vault. */
    async approveAndSend(token, amount, address, abi, functionName, args) {
      await send(token, erc20Abi, 'approve', [address, amount])
      return send(address, abi, functionName, args)
    },
  }
}
