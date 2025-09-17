use borsh::{BorshDeserialize, BorshSerialize};
use solana_program::{
    account_info::{next_account_info, AccountInfo},
    entrypoint,
    entrypoint::ProgramResult,
    msg,
    program_error::ProgramError,
    pubkey::Pubkey,
};

#[derive(BorshSerialize, BorshDeserialize, Debug)]
pub struct CounterAccount {
    pub count: u32,
}

pub enum CounterInstruction {
    Initialize,
    Increment,
    Decrement,
}

impl CounterInstruction {
    pub fn unpack(input: &[u8]) -> Result<Self, ProgramError> {
        match input {
            [0] => Ok(Self::Initialize),
            [1] => Ok(Self::Increment),
            [2] => Ok(Self::Decrement),
            _ => Err(ProgramError::InvalidInstructionData),
        }
    }
}

entrypoint!(process_instruction);

pub fn process_instruction(
    _program_id: &Pubkey,
    accounts: &[AccountInfo],
    instruction_data: &[u8],
) -> ProgramResult {
    let instruction = CounterInstruction::unpack(instruction_data)?;
    let accounts_iter = &mut accounts.iter();
    let counter_account = next_account_info(accounts_iter)?;

    match instruction {
        CounterInstruction::Initialize => {
            msg!("Instruction: Initialize");
            let mut counter_data = CounterAccount { count: 0 };
            counter_data.serialize(&mut &mut counter_account.data.borrow_mut()[..])?;
        }
        CounterInstruction::Increment => {
            msg!("Instruction: Increment");
            let mut counter_data = CounterAccount::try_from_slice(&counter_account.data.borrow())?;
            counter_data.count = counter_data.count.checked_add(1).ok_or(ProgramError::InvalidAccountData)?;
            counter_data.serialize(&mut &mut counter_account.data.borrow_mut()[..])?;
        }
        CounterInstruction::Decrement => {
            msg!("Instruction: Decrement");
            let mut counter_data = CounterAccount::try_from_slice(&counter_account.data.borrow())?;
            counter_data.count = counter_data.count.checked_sub(1).ok_or(ProgramError::InvalidAccountData)?;
            counter_data.serialize(&mut &mut counter_account.data.borrow_mut()[..])?;
        }
    }
    Ok(())
}
