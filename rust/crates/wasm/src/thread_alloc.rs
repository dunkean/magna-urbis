//! Global allocator of both builds.
//!
//! dlmalloc behind one spin lock (the main thread may not block), as std's own, with two differences
//! for a rayon pool running the allocation-heavy urban kernels. Blocks up to 64 KiB are recycled through
//! per-thread free lists, filled and emptied several blocks at a time, so most allocations and frees
//! never take the lock. And the memory grows by large steps: std's grows it by as little as one page, each time
//! at a cost proportional to the memory already held (16,000 inhabitants, one thread: 3,093 growths, 18 s of the
//! 21 s of the building sites), and each growth of a shared memory interrupts every thread. Results do not
//! depend on the allocator.

use dlmalloc::Dlmalloc;
use std::alloc::{GlobalAlloc, Layout};
use std::cell::UnsafeCell;
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, Ordering};

/// Growth of the memory: half its size, within these bounds. Pages never written cost no memory.
const GROWTH: std::ops::RangeInclusive<usize> = (16 << 20)..=(64 << 20);
const PAGE: usize = 64 * 1024;
struct Growth;
unsafe impl dlmalloc::Allocator for Growth {
    fn alloc(&self, size: usize) -> (*mut u8, usize, u32) {
        use core::arch::wasm32::{memory_grow, memory_size};
        let ample = (memory_size(0) * PAGE / 2).clamp(*GROWTH.start(), *GROWTH.end());
        for bytes in [size.max(ample), size] {
            let pages = bytes.div_ceil(PAGE);
            let start = memory_grow(0, pages);
            if start != usize::MAX {
                // The last bytes of the address space stay out: a block never ends at address 0.
                let end_of_space = (start + pages) * PAGE == 0;
                return ((start * PAGE) as *mut u8, pages * PAGE - if end_of_space { 16 } else { 0 }, 0);
            }
        }
        (null_mut(), 0, 0)
    }
    fn remap(&self, _: *mut u8, _: usize, _: usize, _: bool) -> *mut u8 {
        null_mut()
    }
    fn free_part(&self, _: *mut u8, _: usize, _: usize) -> bool {
        false
    }
    fn free(&self, _: *mut u8, _: usize) -> bool {
        false
    }
    fn can_release_part(&self, _: u32) -> bool {
        false
    }
    fn allocates_zeros(&self) -> bool {
        true
    }
    fn page_size(&self) -> usize {
        PAGE
    }
}

struct Heap {
    locked: AtomicBool,
    heap: UnsafeCell<Dlmalloc<Growth>>,
}
// SAFETY: `heap` is only reached by `with`, under the lock.
unsafe impl Sync for Heap {}
static HEAP: Heap = Heap { locked: AtomicBool::new(false), heap: UnsafeCell::new(Dlmalloc::new_with_allocator(Growth)) };
impl Heap {
    /// `f` never unwinds: it only allocates and frees.
    fn with<R>(&self, f: impl FnOnce(&mut Dlmalloc<Growth>) -> R) -> R {
        while self.locked.compare_exchange_weak(false, true, Ordering::Acquire, Ordering::Relaxed).is_err() {
            while self.locked.load(Ordering::Relaxed) {
                std::hint::spin_loop();
            }
        }
        // SAFETY: the lock is held.
        let result = f(unsafe { &mut *self.heap.get() });
        self.locked.store(false, Ordering::Release);
        result
    }
}

const STEP: usize = 16;
/// Alignment of the recycled blocks, dlmalloc's own; larger ones (vectors of SIMD lanes) go to the heap.
const ALIGN: usize = 8;
/// Size classes 16, 32, ... 1024 bytes, then powers of two up to 64 KiB.
const SMALL: usize = 64;
const CLASSES: usize = SMALL + 6;
/// Bytes a thread keeps per size class before half of them go back to the heap.
const CACHE_BYTES: usize = 128 * 1024;
/// Bytes an empty list takes from the heap at once, and the most blocks.
const FILL_BYTES: usize = 4096;
const FILL_BLOCKS: usize = 16;

struct Cache {
    heads: [*mut u8; CLASSES],
    counts: [u32; CLASSES],
}
thread_local! {
    static CACHE: UnsafeCell<Cache> = const {
        UnsafeCell::new(Cache { heads: [null_mut(); CLASSES], counts: [0; CLASSES] })
    };
}

pub struct ThreadCachingAlloc;

#[inline]
fn class(layout: &Layout) -> Option<usize> {
    let size = layout.size().max(1);
    if layout.align() > ALIGN {
        return None;
    }
    if size <= SMALL * STEP {
        return Some((size - 1) / STEP);
    }
    // 2 KiB -> SMALL, 4 KiB -> SMALL + 1, ... 64 KiB -> SMALL + 5.
    let class = SMALL + (size.next_power_of_two().trailing_zeros() as usize - 11);
    (class < CLASSES).then_some(class)
}
#[inline]
fn class_size(class: usize) -> usize {
    if class < SMALL {
        (class + 1) * STEP
    } else {
        2048 << (class - SMALL)
    }
}

impl Cache {
    fn pop(&mut self, class: usize) -> *mut u8 {
        let head = self.heads[class];
        if !head.is_null() {
            // SAFETY: the first word of a free block links to the next one.
            self.heads[class] = unsafe { *(head as *mut *mut u8) };
            self.counts[class] -= 1;
        }
        head
    }
    fn push(&mut self, class: usize, block: *mut u8) {
        // SAFETY: a free block of 16 bytes or more, aligned to 8.
        unsafe { *(block as *mut *mut u8) = self.heads[class] };
        self.heads[class] = block;
        self.counts[class] += 1;
    }
    /// A block of an empty list, which receives a few more on the way.
    #[cold]
    fn fill(&mut self, class: usize) -> *mut u8 {
        let size = class_size(class);
        HEAP.with(|heap| {
            // SAFETY: non-zero sizes, power-of-two alignment.
            let block = unsafe { heap.malloc(size, ALIGN) };
            if !block.is_null() {
                for _ in 1..(FILL_BYTES / size).min(FILL_BLOCKS) {
                    let next = unsafe { heap.malloc(size, ALIGN) };
                    if next.is_null() {
                        break;
                    }
                    self.push(class, next);
                }
            }
            block
        })
    }
    /// Half of a full list returns to the heap.
    #[cold]
    fn drain(&mut self, class: usize) {
        let size = class_size(class);
        HEAP.with(|heap| {
            for _ in 0..self.counts[class].div_ceil(2) {
                let block = self.pop(class);
                // SAFETY: allocated by `fill` with this size and alignment.
                unsafe { heap.free(block, size, ALIGN) };
            }
        });
    }
}

unsafe impl GlobalAlloc for ThreadCachingAlloc {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let Some(c) = class(&layout) else {
            return HEAP.with(|heap| unsafe { heap.malloc(layout.size(), layout.align()) });
        };
        CACHE
            .try_with(|cache| {
                let cache = unsafe { &mut *cache.get() };
                let block = cache.pop(c);
                if block.is_null() { cache.fill(c) } else { block }
            })
            .unwrap_or_else(|_| HEAP.with(|heap| unsafe { heap.malloc(class_size(c), ALIGN) }))
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        let Some(c) = class(&layout) else {
            return HEAP.with(|heap| unsafe { heap.free(ptr, layout.size(), layout.align()) });
        };
        let kept = CACHE.try_with(|cache| {
            let cache = unsafe { &mut *cache.get() };
            cache.push(c, ptr);
            if cache.counts[c] > 2 && cache.counts[c] as usize * class_size(c) > CACHE_BYTES {
                cache.drain(c);
            }
        });
        if kept.is_err() {
            HEAP.with(|heap| unsafe { heap.free(ptr, class_size(c), ALIGN) });
        }
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        // Cleared outside the lock.
        let ptr = unsafe { self.alloc(layout) };
        if !ptr.is_null() {
            unsafe { std::ptr::write_bytes(ptr, 0, layout.size()) };
        }
        ptr
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        // SAFETY (caller contract): new_size is valid for layout.align().
        let new_layout = unsafe { Layout::from_size_align_unchecked(new_size, layout.align()) };
        match (class(&layout), class(&new_layout)) {
            // Same small class: the block already has room.
            (Some(a), Some(b)) if a == b => ptr,
            // Copied outside the lock: dlmalloc's realloc would hold the other threads for the time of the copy.
            _ => {
                let next = unsafe { self.alloc(new_layout) };
                if !next.is_null() {
                    unsafe {
                        std::ptr::copy_nonoverlapping(ptr, next, layout.size().min(new_size));
                        self.dealloc(ptr, layout);
                    }
                }
                next
            }
        }
    }
}
