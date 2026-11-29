import { createTransferCheckedInstruction, getAccount, getAssociatedTokenAddress, getMint, getOrCreateAssociatedTokenAccount, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { clusterApiUrl, Connection, Keypair, PublicKey, Transaction } from '@solana/web3.js'
import bs58 from 'bs58'

const supportedNetworks = new Set(['devnet', 'mainnet-beta'])

function readConfig() {
  const network = process.env.SRC_SOLANA_NETWORK?.trim() || 'devnet'
  if (!supportedNetworks.has(network)) return { enabled: false, network, reason: 'SRC withdrawals are not configured for this Solana network.' }

  const mintText = process.env.SRC_TOKEN_MINT?.trim()
  if (!mintText) return { enabled: false, network, reason: 'SRC withdrawals are coming soon.' }

  let mint
  try {
    mint = new PublicKey(mintText)
  } catch {
    return { enabled: false, network, reason: 'The configured SRC token mint is invalid.' }
  }

  let secretBytes
  try {
    const parsed = JSON.parse(process.env.SRC_TREASURY_SECRET_KEY || '')
    if (!Array.isArray(parsed) || parsed.length !== 64 || parsed.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
      throw new Error('Invalid keypair format.')
    }
    secretBytes = Uint8Array.from(parsed)
  } catch {
    return { enabled: false, network, reason: 'SRC withdrawals are coming soon.' }
  }

  let treasury
  try {
    treasury = Keypair.fromSecretKey(secretBytes)
  } catch {
    return { enabled: false, network, reason: 'The configured SRC treasury keypair is invalid.' }
  }

  const configuredDecimals = Number(process.env.SRC_TOKEN_DECIMALS || 9)
  if (!Number.isInteger(configuredDecimals) || configuredDecimals < 0 || configuredDecimals > 9) {
    return { enabled: false, network, reason: 'The configured SRC token decimals are invalid.' }
  }

  return {
    enabled: true,
    network,
    mint,
    treasury,
    decimals: configuredDecimals,
    rpcUrl: process.env.SRC_SOLANA_RPC_URL?.trim() || clusterApiUrl(network),
  }
}

function connectionFor(config) {
  return new Connection(config.rpcUrl, 'confirmed')
}

export function isValidSolanaAddress(address) {
  try {
    new PublicKey(address)
    return true
  } catch {
    return false
  }
}

export async function getSrcWithdrawalReadiness() {
  const config = readConfig()
  if (!config.enabled) {
    return { enabled: false, network: config.network, message: config.reason }
  }

  const connection = connectionFor(config)
  let mint
  try {
    mint = await getMint(connection, config.mint, 'confirmed', TOKEN_PROGRAM_ID)
  } catch {
    return { enabled: false, network: config.network, message: 'SRC withdrawals are coming soon.' }
  }
  if (mint.decimals !== config.decimals) {
    return { enabled: false, network: config.network, message: 'SRC token decimals do not match the backend configuration.' }
  }
  const treasuryTokenAddress = await getAssociatedTokenAddress(config.mint, config.treasury.publicKey)
  let treasuryTokenAccount
  try {
    treasuryTokenAccount = await getAccount(connection, treasuryTokenAddress, 'confirmed', TOKEN_PROGRAM_ID)
  } catch (error) {
    if (error.name === 'TokenAccountNotFoundError' || error.name === 'TokenInvalidAccountOwnerError') {
      return { enabled: false, network: config.network, message: 'SRC withdrawals are coming soon.' }
    }
    throw error
  }
  if (treasuryTokenAccount.amount <= 0n) {
    return { enabled: false, network: config.network, message: 'SRC withdrawals are coming soon.' }
  }
  return { enabled: true, network: config.network, message: '' }
}

export async function prepareSrcTransfer(destinationText, srcAmount) {
  const config = readConfig()
  if (!config.enabled) throw new Error(config.reason)

  let destination
  try {
    destination = new PublicKey(destinationText)
  } catch {
    throw new Error('Enter a valid Solana wallet address.')
  }
  if (destination.equals(config.treasury.publicKey)) {
    throw new Error('Choose a wallet address other than the SRC treasury.')
  }

  const connection = connectionFor(config)
  const mint = await getMint(connection, config.mint, 'confirmed', TOKEN_PROGRAM_ID)
  if (mint.decimals !== config.decimals) throw new Error('SRC token decimals do not match the backend configuration.')

  const source = await getAssociatedTokenAddress(config.mint, config.treasury.publicKey)
  const treasuryAccount = await getAccount(connection, source, 'confirmed', TOKEN_PROGRAM_ID)
  const amount = BigInt(srcAmount) * (10n ** BigInt(config.decimals))
  if (treasuryAccount.amount < amount) throw new Error('The SRC treasury does not have enough tokens for this withdrawal.')

  const recipient = await getOrCreateAssociatedTokenAccount(
    connection,
    config.treasury,
    config.mint,
    destination,
    false,
    'confirmed',
    undefined,
    TOKEN_PROGRAM_ID,
  )
  const latestBlockhash = await connection.getLatestBlockhash('confirmed')
  const transaction = new Transaction({
    feePayer: config.treasury.publicKey,
    blockhash: latestBlockhash.blockhash,
    lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
  }).add(createTransferCheckedInstruction(
    source,
    config.mint,
    recipient.address,
    config.treasury.publicKey,
    amount,
    config.decimals,
    [],
    TOKEN_PROGRAM_ID,
  ))
  transaction.sign(config.treasury)
  if (!transaction.signature) throw new Error('Could not sign the SRC withdrawal transaction.')

  return {
    connection,
    rawTransaction: transaction.serialize(),
    signature: bs58.encode(transaction.signature),
    blockhash: latestBlockhash.blockhash,
    lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
  }
}

export async function submitSrcTransfer(connection, rawTransaction, signature, confirmation) {
  const submittedSignature = await connection.sendRawTransaction(rawTransaction, {
    skipPreflight: false,
    maxRetries: 3,
  })
  if (submittedSignature !== signature) throw new Error('The SRC withdrawal signature did not match.')
  const result = await connection.confirmTransaction(confirmation, 'confirmed')
  if (result.value.err) throw new Error('The SRC withdrawal transaction failed on Solana.')
  return signature
}

export async function checkSrcTransfer(signature, blockhash, lastValidBlockHeight) {
  const config = readConfig()
  if (!config.enabled) throw new Error(config.reason)
  const connection = connectionFor(config)
  const result = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })
  const status = result.value[0]
  if (status?.err) return 'failed'
  if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return 'confirmed'
  if (await connection.getBlockHeight('confirmed') > lastValidBlockHeight) return 'failed'
  return 'pending'
}
