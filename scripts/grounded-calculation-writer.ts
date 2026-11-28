import { canonical } from "../src/main/private-agent/contracts";
import { jsonSchemaResponseFormat } from "../src/main/private-agent/model";
import { buildSelectionPacket, type WriterInput } from "../src/main/general-tasks/calculated-decision";
import { calculationBody } from "./calculation-authorship";

export { renderGroundedReply } from "../src/main/general-tasks/calculated-decision";

export function buildGroundedRequest(model: string, id: string, input: WriterInput): string {
  const { messages, responseFormat } = buildSelectionPacket(input);
  const wire = JSON.parse(calculationBody(model, id, "write", input.family, messages[0].content!, messages[1].content!));
  wire.response_format = jsonSchemaResponseFormat(responseFormat);
  return canonical(wire);
}
