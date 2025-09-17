import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import * as borsh from "borsh";
import fs from "fs";

// Borsh schema for CounterAccount
class CounterAccount {
  count: number;
  constructor(fields: { count: number } | undefined = undefined) {
    if (fields) {
      this.count = fields.count;
    } else {
      this.count = 0;
    }
  }
}

const CounterAccountSchema = new Map([
  [CounterAccount, { kind: "struct", fields: [["count", "u32"]] }],
]);

// Instruction enum
const INSTRUCTION = {
  INITIALIZE: 0,
  INCREMENT: 1,
  DECREMENT: 2,
};

// Update these with your deployed program ID and payer keypair path
const PROGRAM_ID = new PublicKey("7e8mdPW5KRrvH6eFDomm55VqEtLo9NKYwc61koiBx5go");
const COUNTER_ACCOUNT_PATH = "./counter-keypair.json";
const PAYER_KEYPAIR_PATH = "~/.config/solana/id.json";

function loadKeypair(path: string): Keypair {
  const secretKeyString = fs.readFileSync(path, { encoding: "utf8" });
  const secretKey = Uint8Array.from(JSON.parse(secretKeyString));
  return Keypair.fromSecretKey(secretKey);
}


async function main() {
  const action = process.argv[2]; // "init", "increment", or "decrement"
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  const payer = loadKeypair(PAYER_KEYPAIR_PATH.replace("~", process.env.HOME!));

  // Create or load the counter account
  let counterKeypair: Keypair;
  if (fs.existsSync(COUNTER_ACCOUNT_PATH)) {
    counterKeypair = loadKeypair(COUNTER_ACCOUNT_PATH);
  } else {
    counterKeypair = Keypair.generate();
    fs.writeFileSync(COUNTER_ACCOUNT_PATH, JSON.stringify(Array.from(counterKeypair.secretKey)));
    // Airdrop some SOL to payer if needed
    // await connection.requestAirdrop(payer.publicKey, 1e9);
    // Create the account
    const lamports = await connection.getMinimumBalanceForRentExemption(4); // 4 bytes for u32
    const tx = new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: counterKeypair.publicKey,
        lamports,
        space: 4,
        programId: PROGRAM_ID,
      })
    );
    await sendAndConfirmTransaction(connection, tx, [payer, counterKeypair]);
    console.log("Counter account created:", counterKeypair.publicKey.toBase58());
  }

  // Helper to send instructions
  async function sendInstruction(ix: number) {
    const tx = new Transaction().add({
      keys: [
        { pubkey: counterKeypair.publicKey, isSigner: false, isWritable: true },
      ],
      programId: PROGRAM_ID,
      data: Buffer.from([ix]),
    });
    await sendAndConfirmTransaction(connection, tx, [payer]);
    console.log(`Instruction ${ix} sent`);
  }

  if (action === "init") {
    await sendInstruction(INSTRUCTION.INITIALIZE);
  } else if (action === "increment") {
    await sendInstruction(INSTRUCTION.INCREMENT);
  } else if (action === "decrement") {
    await sendInstruction(INSTRUCTION.DECREMENT);
  } else {
    console.error("Usage: node --loader ts-node/esm client.ts [init|increment|decrement]");
    process.exit(1);
  }

  // Fetch and decode counter
  const accountInfo = await connection.getAccountInfo(counterKeypair.publicKey);
  if (accountInfo) {
    const counter = borsh.deserialize(
      CounterAccountSchema,
      CounterAccount,
      accountInfo.data
    );
    console.log("Counter value:", counter.count);
  } else {
    console.error("Counter account not found");
  }
}



main().catch((err) => {
  console.error(err);
});
