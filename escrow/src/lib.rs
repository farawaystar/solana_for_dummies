//! Escrow program: Solana learning series example

use solana_program::{
    account_info::{next_account_info, AccountInfo},
    entrypoint,
    entrypoint::ProgramResult,
    msg,
    pubkey::Pubkey,
    program_error::ProgramError,
};
use borsh::{BorshDeserialize, BorshSerialize};
use solana_program::program_pack::Pack;
use spl_token;

entrypoint!(process_instruction);

#[derive(BorshSerialize, BorshDeserialize, Debug, PartialEq)]
pub struct Escrow {
    pub initializer_pubkey: Pubkey,
    pub taker_pubkey: Pubkey,
    pub initializer_deposit_token_account: Pubkey,
    pub pda_token_account: Pubkey, // NEW: PDA token account to hold escrowed tokens
    pub taker_expected_token_account: Pubkey,
    pub initializer_amount: u64,
    pub taker_amount: u64,
    pub is_active: bool,
}

#[derive(BorshSerialize, BorshDeserialize, Debug)]
pub enum EscrowInstruction {
    InitializeEscrow {
        initializer_amount: u64,
        taker_amount: u64,
    },
    TakeEscrow,
    CancelEscrow,
}

pub fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    instruction_data: &[u8],
) -> ProgramResult {
    msg!("Escrow program entrypoint");
    let instruction = EscrowInstruction::try_from_slice(instruction_data)
        .map_err(|_| ProgramError::InvalidInstructionData)?;
    match instruction {
        EscrowInstruction::InitializeEscrow { initializer_amount, taker_amount } => {
            msg!("Instruction: InitializeEscrow");
            let account_info_iter = &mut accounts.iter();
            let initializer = next_account_info(account_info_iter)?;
            let escrow_account = next_account_info(account_info_iter)?;
            let initializer_deposit_token_account = next_account_info(account_info_iter)?;
            let pda_token_account = next_account_info(account_info_iter)?; // NEW: PDA's token account
            let taker_expected_token_account = next_account_info(account_info_iter)?;
            let rent_sysvar = next_account_info(account_info_iter)?;
            let token_program = next_account_info(account_info_iter)?;

            // Derive PDA for escrow authority
            let (escrow_pda, _bump) = Pubkey::find_program_address(&[b"escrow"], program_id);
            msg!("Escrow PDA: {}", escrow_pda);

            // Validate PDA token account (should be owned by PDA and for correct mint)
            if *pda_token_account.owner != spl_token::id() {
                return Err(ProgramError::IncorrectProgramId);
            }
            // Validate that the PDA token account's owner is escrow_pda
            let pda_token_account_data = spl_token::state::Account::unpack(&pda_token_account.try_borrow_data()?)?;
            if pda_token_account_data.owner != escrow_pda {
                return Err(ProgramError::InvalidAccountData);
            }
            // Validate that the mint matches the initializer_deposit_token_account's mint
            let initializer_token_account_data = spl_token::state::Account::unpack(&initializer_deposit_token_account.try_borrow_data()?)?;
            if pda_token_account_data.mint != initializer_token_account_data.mint {
                return Err(ProgramError::InvalidAccountData);
            }


            // Validate accounts (stub, add more checks as needed)
            if !initializer.is_signer {
                return Err(ProgramError::MissingRequiredSignature);
            }
            if escrow_account.owner != program_id {
                return Err(ProgramError::IncorrectProgramId);
            }

            // Transfer initializer_amount tokens from initializer_deposit_token_account to PDA's token account
            let ix = spl_token::instruction::transfer(
                token_program.key,
                initializer_deposit_token_account.key,
                pda_token_account.key, // Now transferring to PDA's token account
                initializer.key,
                &[],
                initializer_amount,
            )?;
            solana_program::program::invoke(
                &ix,
                &[
                    initializer_deposit_token_account.clone(),
                    pda_token_account.clone(),
                    initializer.clone(),
                    token_program.clone(),
                ],
            )?;
            msg!("Transferred {} tokens from initializer to PDA's token account", initializer_amount);

            // Create and serialize escrow state (store PDA token account)
            let escrow_state = Escrow {
                initializer_pubkey: *initializer.key,
                taker_pubkey: Pubkey::default(), // Set on TakeEscrow
                initializer_deposit_token_account: *initializer_deposit_token_account.key,
                pda_token_account: *pda_token_account.key, // Store PDA token account
                taker_expected_token_account: *taker_expected_token_account.key,
                initializer_amount,
                taker_amount,
                is_active: true,
            };
            escrow_state.serialize(&mut &mut escrow_account.data.borrow_mut()[..])?;
            msg!("Escrow initialized and state written to account");
            Ok(())
        }
        EscrowInstruction::TakeEscrow => {
            msg!("Instruction: TakeEscrow");
            // TODO: Implement take escrow logic
            Ok(())
        }
        EscrowInstruction::CancelEscrow => {
            msg!("Instruction: CancelEscrow");
            // TODO: Implement cancel escrow logic
            Ok(())
        }
    }
}

