import { expect, test } from "bun:test";
import { type Frame, readFrames } from "./rpc-frames.ts";

function chunks(id: string, frame: object, parts: number, byteLength?: number) {
  const bytes = Buffer.from(JSON.stringify(frame));
  const size = Math.ceil(bytes.length / parts);
  return Array.from({ length: parts }, (_, index) => JSON.stringify({ type: "rpc_chunk", chunkId: id, index, count: parts,
    byteLength: byteLength ?? bytes.length, data: bytes.subarray(index * size, (index + 1) * size).toString("base64") }));
}

async function read(text: string) {
  const frames: Frame[] = [], lines: string[] = [];
  await readFrames(new Response(text).body!, frame => frames.push(frame), line => lines.push(line));
  return { frames, lines };
}

test("plain and chunked frames arrive whole, and every line is recorded", async () => {
  const big = { type: "response", id: "r", data: "x".repeat(40) };
  const lines = [JSON.stringify({ type: "ready" }), ...chunks("c1", big, 3)];
  const result = await read(lines.join("\n") + "\n");
  expect(result.frames).toEqual([{ type: "ready" }, big]);
  expect(result.lines).toEqual(lines);
});

test("a last line cut off before its newline is rejected", async () => {
  await expect(read(JSON.stringify({ type: "ready" }) + "\n" + '{"type":"respo')).rejects.toThrow();
});

test("a chunk sequence cut off at the end of the stream is rejected", async () => {
  const lines = chunks("c2", { type: "response", id: "r", data: "y".repeat(40) }, 3).slice(0, 2);
  await expect(read(lines.join("\n") + "\n")).rejects.toThrow();
});

test("a reassembled frame whose size differs from its declared length is rejected", async () => {
  const frame = { type: "response", id: "r", data: "z".repeat(40) };
  const declared = Buffer.byteLength(JSON.stringify(frame)) + 5;
  await expect(read(chunks("c3", frame, 2, declared).join("\n") + "\n")).rejects.toThrow();
});
