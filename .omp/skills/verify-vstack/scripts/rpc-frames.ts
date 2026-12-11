export type Frame = { type: string; [key: string]: any };

export async function readFrames(stdout: ReadableStream<Uint8Array>, accept: (frame: Frame) => void, record: (line: string) => void) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const whole = new TextDecoder("utf-8", { fatal: true });
  let pending = "";
  let chunk: { id: string; count: number; size: number; parts: Buffer[] } | undefined;
  for await (const data of stdout) {
    pending += decoder.decode(data, { stream: true });
    let end: number;
    while ((end = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      record(line);
      const frame: Frame = JSON.parse(line);
      if (frame.type !== "rpc_chunk") {
        if (chunk) throw new Error("Interrupted RPC chunk sequence");
        accept(frame);
        continue;
      }
      if (!chunk && frame.index === 0) chunk = { id: frame.chunkId, count: frame.count, size: frame.byteLength, parts: [] };
      if (!chunk || frame.chunkId !== chunk.id || frame.index !== chunk.parts.length || frame.count !== chunk.count || frame.byteLength !== chunk.size) {
        throw new Error("Invalid RPC chunk sequence");
      }
      chunk.parts.push(Buffer.from(frame.data, "base64"));
      if (chunk.parts.length === chunk.count) {
        const bytes = Buffer.concat(chunk.parts);
        if (bytes.length !== chunk.size) throw new Error("Invalid reassembled RPC frame size");
        chunk = undefined;
        accept(JSON.parse(whole.decode(bytes)));
      }
    }
  }
  if (pending + decoder.decode() || chunk) throw new Error("Incomplete RPC frame at EOF");
}
