import { expect, it } from "vitest";
import { requiresOnePageVendorMemo } from "../../src/main/general-tasks/vendor-page";

it("distinguishes the requested output length from source length and explicit waivers", () => {
  for (const goal of ["Send a one-page decision.", "Fit it on one page.", "Don’t exceed a single page.",
    "Write a one‑pager for the trustees.", "请用一页纸比较这些报价。", "No one-page limit on the appendix. Give me a one-page memo."])
    expect(requiresOnePageVendorMemo(goal), goal).toBe(true);
  for (const goal of ["There is no one-page limit.", "Do not make this a one-page memo.",
    "A one-page memo is not required.", "Compare the two one-page quotes in a full report.",
    "The memo does not need to fit on one page.", "Please give me a two-page memo."])
    expect(requiresOnePageVendorMemo(goal), goal).toBe(false);
});
