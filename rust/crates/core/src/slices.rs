//! A queue for least-cost walks over a grid, by slices of cost instead of a sorted heap.
//!
//! With slices no deeper than the cheapest step, the entries of a slice never lower one another: they come out in any
//! order and the costs reached are those of a sorted queue, for a push and a pop that only move the end of a list.
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// Costs beyond this many slices (reached over cliffs or wide rivers only) wait in a heap.
const LIMIT: usize = 1 << 16;

pub(crate) struct Slices {
    depth: f64,
    lists: Vec<Vec<(f64, u32)>>,
    at: usize,
    /// Buffers of the emptied slices.
    spare: Vec<Vec<(f64, u32)>>,
    far: BinaryHeap<Reverse<(u64, u32)>>,
}

impl Slices {
    /// `depth`: the cost of the cheapest step, or less.
    pub fn new(depth: f64) -> Self {
        Slices { depth, lists: vec![], at: 0, spare: vec![], far: BinaryHeap::new() }
    }

    /// Empties the queue for another walk, its buffers kept.
    pub fn restart(&mut self, depth: f64) {
        self.depth = depth;
        for list in self.lists.iter_mut().skip(self.at) {
            list.clear();
        }
        self.at = 0;
        self.far.clear();
    }

    pub fn push(&mut self, cost: f64, id: u32) {
        let slice = ((cost / self.depth) as usize).max(self.at);
        if slice >= LIMIT {
            // Non-negative numbers order as their bits.
            self.far.push(Reverse((cost.to_bits(), id)));
            return;
        }
        if slice >= self.lists.len() {
            self.lists.resize_with(slice + 1, Vec::new);
        }
        let list = &mut self.lists[slice];
        if list.capacity() == 0 && let Some(used) = self.spare.pop() {
            *list = used;
        }
        list.push((cost, id));
    }

    /// An entry of the lowest slice; the caller drops those whose cost was lowered since.
    pub fn pop(&mut self) -> Option<(f64, u32)> {
        while let Some(list) = self.lists.get_mut(self.at) {
            if let Some(entry) = list.pop() {
                return Some(entry);
            }
            if list.capacity() > 0 {
                self.spare.push(std::mem::take(list));
            }
            self.at += 1;
        }
        self.far.pop().map(|Reverse((bits, id))| (f64::from_bits(bits), id))
    }

    /// No entry left costs less than this.
    pub fn floor(&self) -> f64 {
        self.at as f64 * self.depth
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slices_reach_the_costs_of_a_sorted_queue() {
        // A 60 × 60 grid of uneven steps, a few of them far beyond the last slice.
        let n = 60;
        let step = |j: usize| if j % 97 == 0 { 1e6 } else { 1.0 + (j * 7919 % 101) as f64 / 10.0 };
        let next = |i: usize| {
            let (x, y) = (i % n, i / n);
            [(x > 0).then(|| i - 1), (x + 1 < n).then(|| i + 1), (y > 0).then(|| i - n), (y + 1 < n).then(|| i + n)].into_iter().flatten()
        };
        let mut sorted = vec![f64::INFINITY; n * n];
        sorted[0] = 0.0;
        for _ in 0..4 * n {
            for i in 0..n * n {
                for j in next(i) {
                    sorted[j] = sorted[j].min(sorted[i] + step(j));
                }
            }
        }
        let mut queue = Slices::new(0.5);
        for depth in [1.0, 0.3] {
            queue.restart(depth);
            queue.push(5.0, 3);
            queue.restart(depth);
            let mut cost = vec![f64::INFINITY; n * n];
            cost[0] = 0.0;
            queue.push(0.0, 0);
            while let Some((c, i)) = queue.pop() {
                if c > cost[i as usize] {
                    continue;
                }
                for j in next(i as usize) {
                    if c + step(j) < cost[j] {
                        cost[j] = c + step(j);
                        queue.push(cost[j], j as u32);
                    }
                }
            }
            assert_eq!(cost, sorted);
        }
    }
}
