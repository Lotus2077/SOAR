import { describe, expect, it } from "vitest";
import { sourceReview, exportReview } from "../../scripts/decision-review-shadow";

describe("shadow decision review", () => {
  const source = sourceReview("Write the notice.", [{ name: "policy.txt", text: "Approval is pending.\nUse the usual queue." }]);
  const review = exportReview(source.evidence, null, { name: "notice.html", text: "<p>Approved.</p>" }, "Approved.");
  const issue = { kind: "incorrect", sourceId: "S2", exportId: "E1", observed: "Says approved",
    required: "Leave pending", consequence: "A recipient might release the item" };
  it("keeps the independent source reading free of candidate data", () => {
    const body = JSON.parse(source.request("local", "test-source"));
    expect(JSON.parse(body.messages[1].content)).toEqual({ evidence: source.evidence });
    expect(source.parse('{"obligations":[{"sourceId":"S2","action":"Hold"}]}').obligations).toHaveLength(1);
    expect(() => source.parse('{"obligations":[{"sourceId":"E1","action":"Release"}]}')).toThrow("unknown_source_line");
  });
  it("binds each material finding to the evidence and actual rendered lines", () => {
    expect(review.parse(JSON.stringify({ disposition: "material_error", findings: [issue] })).findings).toHaveLength(1);
    expect(() => review.parse(JSON.stringify({ disposition: "material_error", findings: [{ ...issue, exportId: "E2" }] }))).toThrow("unbound_finding");
    expect(() => review.parse(JSON.stringify({ disposition: "usable", findings: [issue] }))).toThrow("inconsistent_disposition");
    expect(() => review.parse('{"disposition":"usable","findings":[],"findings":[]}')).toThrow();
    expect(review.parse('{"disposition":"abstain","findings":[]}').disposition).toBe("abstain");
  });
});
