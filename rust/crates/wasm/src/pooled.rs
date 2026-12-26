//! Entry of the long kernels into the rayon pool.
//!
//! The worker that calls the engine is not a thread of the pool: each parallel loop it starts puts it
//! to sleep and wakes it again, and it computes nothing meanwhile. A town plan starts hundreds of short
//! loops, so a whole kernel runs as one pool job instead: its loops then split between the pool's own
//! threads without that round trip. Results never depend on the thread count (`urban::par`).

#[cfg(feature = "threads")]
mod waiting {
    use wasm_bindgen::prelude::*;
    #[wasm_bindgen]
    extern "C" {
        #[wasm_bindgen(thread_local_v2, js_name = document)]
        static DOCUMENT: Option<JsValue>;
    }
    thread_local!(static ALLOWED: bool = DOCUMENT.with(Option::is_none));
    /// A page's main thread may not sleep (`Atomics.wait` throws there): its short calls stay serial.
    pub(super) fn allowed() -> bool {
        ALLOWED.with(|allowed| *allowed)
    }
}

/// `f()`, as one job of the pool when there is one.
pub(crate) fn run<R: Send>(f: impl FnOnce() -> R + Send) -> R {
    #[cfg(feature = "threads")]
    if waiting::allowed() && rayon::current_num_threads() > 1 {
        return rayon::scope(|_| f());
    }
    f()
}

/// `run`, for a job that sends messages before its end: `receive` handles them on the calling thread,
/// the only one that may call its JavaScript functions.
pub(crate) fn run_with_messages<M: Send + 'static, R: Send>(mut receive: impl FnMut(M), f: impl FnOnce(std::sync::mpsc::Sender<M>) -> R + Send) -> R {
    let (sender, messages) = std::sync::mpsc::channel();
    #[cfg(feature = "threads")]
    if waiting::allowed() && rayon::current_num_threads() > 1 {
        let mut result = None;
        rayon::in_place_scope(|scope| {
            let result = &mut result;
            scope.spawn(move |_| *result = Some(f(sender)));
            // Ends when the job drops its sender, by returning or by a panic, which the scope passes on.
            messages.iter().for_each(&mut receive);
        });
        return result.expect("the scope waits for its job");
    }
    let result = f(sender);
    messages.iter().for_each(&mut receive);
    result
}
