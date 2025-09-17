console.log('TOP-LEVEL SCRIPT LOADED');
const { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } = require("@solana/web3.js");
const { getOrCreateAssociatedTokenAccount, createMint, mintTo } = require("@solana/spl-token");
const borsh = require("borsh");
const fs = require("fs");

// Replace with your deployed program ID
const PROGRAM_ID = new PublicKey("CRUHrWXiYJYNJjFDYoy1V4J6yiuSGZN9fAHyw7qYhDMy");
const FAUCET_AUTHORITY_SEED = Buffer.from("faucet");
const CONFIG_ACCOUNT_PATH = "./faucet-config-keypair.json";
const PAYER_KEYPAIR_PATH = "~/.config/solana/id.json";

/**
 * FaucetConfig for borsh serialization
 * @typedef {{ mint: Uint8Array }} FaucetConfigFields
 */
class FaucetConfig {
  /** @type {Uint8Array} */
  mint;
  /**
   * @param {FaucetConfigFields} fields
   */
  constructor(fields: { mint: Uint8Array }) {
    this.mint = fields.mint;
  }
}
const FaucetConfigSchema = new Map([
  [FaucetConfig, { kind: "struct", fields: [["mint", [32]]] }],
]);

/**
 * Loads a Solana Keypair from a JSON file
 * @param {string} path
 * @returns {any} Keypair
 */
function loadKeypair(path: string) {
  const secretKeyString = fs.readFileSync(path, { encoding: "utf8" });
  const secretKey = Uint8Array.from(JSON.parse(secretKeyString));
  return Keypair.fromSecretKey(secretKey);
}

/**
 * Main entrypoint for the Token Faucet client
 * @returns {Promise<void>}
 */
async function main() {
  console.log('Starting Token Faucet client...');
  const action = process.argv[2]; // "init" or "mint"
  console.log('Action:', action);
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  console.log('Connection established');
  const payerPath = PAYER_KEYPAIR_PATH.replace("~", process.env.HOME!);
  console.log('Loading payer from', payerPath);
  const payer = loadKeypair(payerPath);
  console.log('Payer pubkey:', payer.publicKey.toBase58());

  // Derive the faucet PDA
  const [faucetPda] = await PublicKey.findProgramAddress([FAUCET_AUTHORITY_SEED], PROGRAM_ID);
  console.log('Faucet PDA:', faucetPda.toBase58());

  // Load or create config account keypair
  /** @type {any} */
let configKeypair;
  if (fs.existsSync(CONFIG_ACCOUNT_PATH)) {
    configKeypair = loadKeypair(CONFIG_ACCOUNT_PATH);
    console.log('Loaded config keypair from disk:', configKeypair.publicKey.toBase58());
  } else {
    configKeypair = Keypair.generate();
    fs.writeFileSync(CONFIG_ACCOUNT_PATH, JSON.stringify(Array.from(configKeypair.secretKey)));
    console.log('Generated new config keypair:', configKeypair.publicKey.toBase58());
  }

  if (action === "init") {
    // Create the mint with faucet PDA as authority
    const mint = await createMint(
      connection,
      payer,
      faucetPda,
      null,
      9 // decimals
    );
    console.log("Mint created:", mint.toBase58());

    // Create the config account
    const configSpace = 32; // 32 bytes for mint pubkey
    const lamports = await connection.getMinimumBalanceForRentExemption(configSpace);
    const tx = new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: configKeypair.publicKey,
        lamports,
        space: configSpace,
        programId: PROGRAM_ID,
      }),
      {
        keys: [
          { pubkey: configKeypair.publicKey, isSigner: true, isWritable: true },
        ],
        programId: PROGRAM_ID,
        data: Buffer.concat([
          Buffer.from([0]), // Initialize instruction
          mint.toBuffer(),
        ]),
      }
    );
    await sendAndConfirmTransaction(connection, tx, [payer, configKeypair]);
    console.log("Faucet config initialized:", configKeypair.publicKey.toBase58());
  } else if (action === "mint") {
    // Accept optional recipient public key
    const recipientArg = process.argv[3];
    let recipientPubkey;
    if (recipientArg) {
      try {
        recipientPubkey = new PublicKey(recipientArg);
        console.log('Minting to provided recipient:', recipientPubkey.toBase58());
      } catch (e) {
        console.error('Invalid recipient public key:', recipientArg);
        process.exit(1);
      }
    } else {
      recipientPubkey = payer.publicKey;
      console.log('No recipient specified, minting to payer:', recipientPubkey.toBase58());
    }
    // Load config to get the mint address
    const configAccount = await connection.getAccountInfo(configKeypair.publicKey);
    if (!configAccount) throw new Error("Config account not found");
    const config = borsh.deserialize(
      FaucetConfigSchema,
      FaucetConfig,
      configAccount.data
    );
    const mint = new PublicKey(config.mint);

    // Get or create user's associated token account
    const userTokenAccount = await getOrCreateAssociatedTokenAccount(
      connection,
      payer,
      mint,
      recipientPubkey
    );

    // Build MintToUser instruction
    // const amount = 1000000000; // 1 token if decimals=9
    const amount = 1_000_000_000_000_000; // 1 million tokens (with 9 decimals)
    const ix = {
      keys: [
        { pubkey: configKeypair.publicKey, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: true },
        { pubkey: userTokenAccount.address, isSigner: false, isWritable: true },
        { pubkey: faucetPda, isSigner: false, isWritable: false },
        { pubkey: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), isSigner: false, isWritable: false },
      ],
      programId: PROGRAM_ID,
      data: Buffer.concat([
        Buffer.from([1]), // MintToUser instruction
        Buffer.from(Uint8Array.of(...new BN(amount).toArray("le", 8))),
      ]),
    };
    const tx = new Transaction().add(ix);
    await sendAndConfirmTransaction(connection, tx, [payer]);
    console.log("Minted tokens to:", userTokenAccount.address.toBase58());
  } else {
    console.error("Usage: npx ts-node client.ts [init|mint] [recipient_pubkey (optional for mint)]");
    process.exit(1);
  }
}

const BN = require("bn.js");
main().catch((err) => {
  console.error('Error:', err);
  if (err instanceof Error && err.stack) {
    console.error(err.stack);
  } else {
    try {
      console.error('Stringified error:', JSON.stringify(err));
    } catch {}
  }
  process.exit(1);
});
