const {
  Connection,
  PublicKey,
  Keypair,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} = require('@solana/web3.js');
const {
  getOrCreateAssociatedTokenAccount,
  TOKEN_PROGRAM_ID,
} = require('@solana/spl-token');
const borsh = require('borsh');
const fs = require('fs');
const BN = require('bn.js');

// Borsh schema for EscrowInstruction
class InitializeEscrow {
  constructor(fields) {
    this.initializer_amount = fields.initializer_amount;
    this.taker_amount = fields.taker_amount;
  }
}
const EscrowInstructionSchema = new Map([
  [InitializeEscrow, {
    kind: 'struct',
    fields: [
      ['initializer_amount', 'u64'],
      ['taker_amount', 'u64'],
    ],
  }],
]);

async function main() {
  const connection = new Connection('https://api.devnet.solana.com', 'confirmed');
  const programId = new PublicKey('<REPLACE_WITH_ESCROW_PROGRAM_ID>');
  const payer = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(process.env.PAYER_KEYPAIR || process.env.HOME + '/.config/solana/id.json')))
  );

  // Replace with your actual mint addresses and accounts
  const initializerDepositTokenAccount = new PublicKey('<REPLACE_WITH_INITIALIZER_TOKEN_ACCOUNT>');
  const takerExpectedTokenAccount = new PublicKey('<REPLACE_WITH_TAKER_EXPECTED_TOKEN_ACCOUNT>');
  const mint = new PublicKey('<REPLACE_WITH_TOKEN_MINT>');
  const initializerAmount = 1000000; // Example: 1,000,000 base units
  const takerAmount = 1000000;       // Example: 1,000,000 base units

  // 1. Derive the escrow PDA
  const [escrowPda] = PublicKey.findProgramAddressSync([Buffer.from('escrow')], programId);

  // 2. Create the PDA's associated token account (if not exists)
  const pdaTokenAccount = await getOrCreateAssociatedTokenAccount(
    connection,
    payer,
    mint,
    escrowPda,
    true // allow owner off curve
  );

  // 3. Create the escrow state account
  const escrowAccount = Keypair.generate();
  const escrowAccountSize = 8 + 32 * 5 + 8 * 2 + 1; // adjust as needed for struct
  const createEscrowAccountIx = SystemProgram.createAccount({
    fromPubkey: payer.publicKey,
    newAccountPubkey: escrowAccount.publicKey,
    lamports: await connection.getMinimumBalanceForRentExemption(escrowAccountSize),
    space: escrowAccountSize,
    programId,
  });

  // 4. Build the InitializeEscrow instruction
  const ixData = borsh.serialize(
    EscrowInstructionSchema,
    new InitializeEscrow({ initializer_amount: new BN(initializerAmount), taker_amount: new BN(takerAmount) })
  );
  const initIx = {
    keys: [
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: escrowAccount.publicKey, isSigner: false, isWritable: true },
      { pubkey: initializerDepositTokenAccount, isSigner: false, isWritable: true },
      { pubkey: pdaTokenAccount.address, isSigner: false, isWritable: true },
      { pubkey: takerExpectedTokenAccount, isSigner: false, isWritable: false },
      { pubkey: PublicKey.findProgramAddressSync([Buffer.from('rent')], SystemProgram.programId)[0], isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    programId,
    data: Buffer.from(ixData),
  };

  // 5. Send the transaction
  const tx = new Transaction().add(createEscrowAccountIx, initIx);
  await sendAndConfirmTransaction(
    connection,
    tx,
    [payer, escrowAccount]
  );
  console.log('Escrow initialized!');
}

main().catch(console.error);
