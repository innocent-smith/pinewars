// Two sockets to the server, each carrying everything. On a home or wireless line a single socket freezes for
// a fifth of a second or more whenever a packet goes missing; two rarely freeze together. The server numbers
// its messages, and this hands each one over once, in order, from whichever line brought it first.
export class Merge {
  constructor(deliver, now = () => performance.now()) {
    this.deliver = deliver; this.now = now;
    this.next = 1; this.buf = new Map(); this.lines = new Map(); this.at = new Map(); this.waitAt = null;
  }
  open(line) { this.lines.set(line, { max: 0, late: 0, n: 0, since: this.now() }); }
  close(line) { this.lines.delete(line); this.flush(); }

  push(line, n, m) {
    if (n == null) { this.deliver(m); return; }
    const L = this.lines.get(line);
    if (!L) return;
    L.max = Math.max(L.max, n); L.n++;
    if (n < this.next || this.buf.has(n)) {
      // The other line's copy came first: note how far behind this one runs.
      const was = this.at.get(n);
      if (was != null) L.late += (this.now() - was - L.late) * 0.06;
      return;
    }
    L.late *= 0.94;
    this.at.set(n, this.now()); this.at.delete(n - 300);
    this.buf.set(n, m);
    this.flush();
  }

  flush() {
    while (this.buf.size) {
      const m = this.buf.get(this.next);
      if (m) { this.buf.delete(this.next++); this.waitAt = null; this.deliver(m); continue; }
      // Missing one. Wait while some line may still bring it (they each run in order), but not for long.
      const may = [...this.lines.values()].some((L) => L.max < this.next);
      this.waitAt ??= this.now();
      if (may && this.now() - this.waitAt < 1500) return;
      this.next = Math.min(...this.buf.keys()); this.waitAt = null;
    }
    this.waitAt = null;
  }
}
