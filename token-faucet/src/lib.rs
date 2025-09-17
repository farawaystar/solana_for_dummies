use borsh::{BorshDeserialize, BorshSerialize};
use solana_program::{
    account_info::{next_account_info, AccountInfo},
    entrypoint,
    entrypoint::ProgramResult,
    msg,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey::Pubkey,
    system_instruction,
};

/// PDA seed for the faucet authority
const FAUCET_AUTHORITY_SEED: &[u8] = b"faucet";

#[derive(BorshSerialize, BorshDeserialize, Debug)]
pub struct FaucetConfig {
    pub mint: Pubkey,
}

pub enum FaucetInstruction {
    /// Initializes the faucet with a mint
    Initialize { mint: Pubkey },
    /// Mints tokens to a user
    MintToUser { amount: u64 },
}

impl FaucetInstruction {
    pub fn unpack(input: &[u8]) -> Result<Self, ProgramError> {
        match input[0] {
            0 => {
                let mint = Pubkey::new_from_array(input[1..33].try_into().unwrap());
                Ok(Self::Initialize { mint })
            }
            1 => {
                let amount = u64::from_le_bytes(input[1..9].try_into().unwrap());
                Ok(Self::MintToUser { amount })
            }
            _ => Err(ProgramError::InvalidInstructionData),
        }
    }
}

entrypoint!(process_instruction);

pub fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    instruction_data: &[u8],
) -> ProgramResult {
    let instruction = FaucetInstruction::unpack(instruction_data)?;
    let accounts_iter = &mut accounts.iter();

    match instruction {
        FaucetInstruction::Initialize { mint } => {
            msg!("Instruction: Initialize Faucet");
            let config_account = next_account_info(accounts_iter)?;
            let mut config_data = FaucetConfig { mint };
            config_data.serialize(&mut &mut config_account.data.borrow_mut()[..])?;
        }
        FaucetInstruction::MintToUser { amount } => {
            msg!("Instruction: Mint To User");
            // Accounts expected:
            // 0. [writable] Faucet config account
            // 1. [writable] Mint account
            // 2. [writable] User's token account
            // 3. [signer]   Faucet authority PDA
            // 4. []        SPL Token program

            let config_account = next_account_info(accounts_iter)?;
            let mint_account = next_account_info(accounts_iter)?;
            let user_token_account = next_account_info(accounts_iter)?;
            let faucet_authority = next_account_info(accounts_iter)?;
            let token_program = next_account_info(accounts_iter)?;

            // Deserialize config and check mint matches
            let config_data = FaucetConfig::try_from_slice(&config_account.data.borrow())?;
            if *mint_account.key != config_data.mint {
                msg!("Error: Mint account does not match faucet config");
                return Err(ProgramError::InvalidAccountData);
            }

            // Derive PDA and check
            let (pda, bump) = Pubkey::find_program_address(&[FAUCET_AUTHORITY_SEED], program_id);
            if *faucet_authority.key != pda {
                msg!("Error: Faucet authority PDA mismatch");
                return Err(ProgramError::InvalidSeeds);
            }

            // Build CPI to SPL Token mint_to
            let ix = spl_token::instruction::mint_to(
                token_program.key,
                mint_account.key,
                user_token_account.key,
                faucet_authority.key,
                &[],
                amount,
            )?;
            invoke_signed(
                &ix,
                &[
                    mint_account.clone(),
                    user_token_account.clone(),
                    faucet_authority.clone(),
                    token_program.clone(),
                ],
                &[&[FAUCET_AUTHORITY_SEED, &[bump]]],
            )?;
        }
    }
    Ok(())
}
