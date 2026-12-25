//! One plan per call for a WebAssembly host: write a card at `room(len)`, then `draw(len, seed)` gives the length of the plan at `read()`.
use magna_urbis_interiors::{Card, plan};
use std::cell::RefCell;

thread_local! {
    static BUFFER: RefCell<Vec<u8>> = const { RefCell::new(vec![]) };
}

#[unsafe(no_mangle)]
pub extern "C" fn room(len: usize) -> *mut u8 {
    BUFFER.with_borrow_mut(|b| {
        b.resize(len, 0);
        b.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn read() -> *const u8 {
    BUFFER.with_borrow(|b| b.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn draw(len: usize, seed: u32) -> usize {
    BUFFER.with_borrow_mut(|b| {
        let card: Card = serde_json::from_slice(&b[..len]).expect("a card");
        *b = serde_json::to_vec(&plan(&card, &seed.to_string())).expect("a plan");
        b.len()
    })
}
