import { describe, expect, it, vi } from "vitest";
import { assembleSseChatCompletion, type PrivateAgentBroker } from "../../src/main/private-agent/broker";
import { PrivateAgentModel, type PrivateModelConfig } from "../../src/main/private-agent/model";

// The harness review's B3 asks that every writer call record its reasoning tokens. The owned server reports them inside
// `completion_tokens` as `completion_tokens_details.reasoning_tokens`; the chat-completions decoder keeps a usable count as
// `usage.thinkingTokens`, and an unusable one is left out without failing the call or changing its fee.
const messages = [{ role: "system" as const, content: "Act." }, { role: "user" as const, content: "Go." }];
const BASE: PrivateModelConfig = { destinationId: "owned", model: "Synthetic", maxOutputTokens: 4096, inputUsdPerMillion: 0, outputUsdPerMillion: 0, thinking: "medium" };
const completion = (usage: unknown) => ({ model: "Synthetic", choices: [{ message: { content: "done" }, finish_reason: "stop" }], usage });
async function call(reply: unknown, change: Partial<PrivateModelConfig> = {}, raw?: Buffer) {
  let feeMicrousd: number | undefined;
  const request = vi.fn(async (_input: { body: string }, settle: (bytes: Buffer) => number) => {
    const bytes = raw ?? Buffer.from(JSON.stringify(reply));
    feeMicrousd = settle(bytes);
    return { bytes, receipt: { feeMicrousd } };
  });
  const result = await new PrivateAgentModel({ request } as unknown as PrivateAgentBroker, { ...BASE, ...change }, "job", "writer")
    .complete(messages, [], new AbortController().signal);
  return { result, feeMicrousd };
}

describe("reasoning tokens on the chat-completions shape (the harness review's B3)", () => {
  it("keeps the count the owned server reports inside the completion tokens, on both thinking modes and both chat shapes", async () => {
    for (const change of [{}, { thinking: "disabled" as const }, { api: "vllm" as const }, { streaming: true }, { api: "openai" as const }]) {
      for (const [reasoning, total] of [[700, 900], [0, 40], [4096, 4096]] as const) {
        const { result } = await call(completion({ prompt_tokens: 100, completion_tokens: total, completion_tokens_details: { reasoning_tokens: reasoning } }), change);
        expect(result.usage, JSON.stringify(change)).toEqual({ inputTokens: 100, outputTokens: total, totalTokens: 100 + total, cacheReadTokens: 0, cacheWriteTokens: 0,
          thinkingTokens: reasoning });
      }
    }
  });

  it("keeps the count through the streamed reply the transport assembles", async () => {
    const chunks = [{ id: "c1", model: "Synthetic", choices: [{ index: 0, delta: { reasoning_content: "hidden" } }] },
      { id: "c1", choices: [{ index: 0, delta: { content: "done" } }] }, { id: "c1", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
      { id: "c1", choices: [], usage: { prompt_tokens: 100, completion_tokens: 900, completion_tokens_details: { reasoning_tokens: 850 } } }];
    const raw = assembleSseChatCompletion(`${chunks.map(chunk => `data: ${JSON.stringify(chunk)}`).join("\n")}\ndata: [DONE]\n`);
    const { result } = await call(undefined, { streaming: true }, raw);
    expect(result).toMatchObject({ content: "done", usage: { outputTokens: 900, thinkingTokens: 850 } });
  });

  it("records nothing when the count is missing or unusable, and never fails the call for it", async () => {
    const details: unknown[] = [undefined, null, {}, "850", [850], { reasoning_tokens: null }, { reasoning_tokens: "850" }, { reasoning_tokens: -1 },
      { reasoning_tokens: 1.5 }, { reasoning_tokens: 901 }, { reasoning_tokens: Number.MAX_SAFE_INTEGER + 1 }, { reasoning_tokens: true }, { other: 3 }];
    for (const value of details) {
      const usage = { prompt_tokens: 100, completion_tokens: 900, ...(value === undefined ? {} : { completion_tokens_details: value }) };
      const { result } = await call(completion(usage));
      expect(result.usage, JSON.stringify(value)).toEqual({ inputTokens: 100, outputTokens: 900, totalTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0 });
    }
  });

  it("leaves the fee and every other usage field as they were: the count is already inside the completion tokens", async () => {
    const priced = { inputUsdPerMillion: 2, outputUsdPerMillion: 10 };
    const plain = await call(completion({ prompt_tokens: 100, completion_tokens: 900 }), priced);
    const reported = await call(completion({ prompt_tokens: 100, completion_tokens: 900, completion_tokens_details: { reasoning_tokens: 850 } }), priced);
    expect(reported.feeMicrousd).toBe(plain.feeMicrousd);
    expect(reported.feeMicrousd).toBe(9_200);
    const { thinkingTokens, ...rest } = reported.result.usage!;
    expect(thinkingTokens).toBe(850);
    expect(rest).toEqual(plain.result.usage);
  });
});
