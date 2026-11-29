export type BufferedChunk = { id: string; data: string };

type BufferedOutput = { chunks: BufferedChunk[]; head: number; size: number };

const defaultBufferLimit = 2 * 1024 * 1024;
const defaultChunkLimit = 8000;

export class TerminalBuffer {
  private outputHistory = new Map<string, BufferedOutput>();
  private historyOrder: BufferedChunk[] = [];
  private historySize = 0;
  private historyHead = 0;

  constructor(
    private bufferLimit = defaultBufferLimit,
    private chunkLimit = defaultChunkLimit,
  ) {}

  append(id: string, data: string) {
    let history = this.outputHistory.get(id);
    if (!history) {
      history = { chunks: [], head: 0, size: 0 };
      this.outputHistory.set(id, history);
    }
    const chunk = { id, data: data.length > this.bufferLimit ? data.slice(-this.bufferLimit) : data };
    history.chunks.push(chunk);
    history.size += chunk.data.length;
    this.historyOrder.push(chunk);
    this.historySize += chunk.data.length;
    this.trim();
  }

  forEach(id: string, visit: (chunk: BufferedChunk) => boolean) {
    const history = this.outputHistory.get(id);
    if (!history) return;
    for (let index = history.head; index < history.chunks.length; index += 1) {
      if (!visit(history.chunks[index])) return;
    }
  }

  replay(id: string) {
    let text = "";
    this.forEach(id, (chunk) => {
      text += chunk.data;
      return true;
    });
    return text;
  }

  forget(id: string) {
    const history = this.outputHistory.get(id);
    if (!history) return;
    this.historySize -= history.size;
    this.outputHistory.delete(id);
    this.historyOrder = this.historyOrder.filter((chunk) => chunk.id !== id);
    this.historyHead = 0;
  }

  get size() {
    return this.historySize;
  }

  get chunkCount() {
    return this.historyOrder.length - this.historyHead;
  }

  private trim() {
    while (
      (this.historySize > this.bufferLimit ||
        this.historyOrder.length - this.historyHead > this.chunkLimit) &&
      this.historyHead < this.historyOrder.length
    ) {
      const oldest = this.historyOrder[this.historyHead];
      this.historyHead += 1;
      const owner = this.outputHistory.get(oldest.id);
      if (!owner) continue;
      if (owner.chunks[owner.head] !== oldest) continue;
      owner.head += 1;
      owner.size -= oldest.data.length;
      this.historySize -= oldest.data.length;
      if (owner.head >= owner.chunks.length) {
        this.outputHistory.delete(oldest.id);
      } else if (owner.head > 1024 && owner.head * 2 >= owner.chunks.length) {
        owner.chunks = owner.chunks.slice(owner.head);
        owner.head = 0;
      }
    }
    if (this.historyHead > 1024 && this.historyHead * 2 >= this.historyOrder.length) {
      this.historyOrder = this.historyOrder.slice(this.historyHead);
      this.historyHead = 0;
    }
  }
}
