import { BankAdminSchema, BankSavedSchema } from "@cediah/contracts";
import { forwardGuidedLearningRequest } from "@/lib/server/guided-learning-route";

const apiPath = "/v1/admin/question-bank";

export function GET(request: Request) {
  return forwardGuidedLearningRequest({
    apiPath: apiPath + new URL(request.url).search,
    method: "GET",
    request,
    responseSchema: BankAdminSchema,
  });
}

export function POST(request: Request) {
  return forwardGuidedLearningRequest({ apiPath, method: "POST", request, responseSchema: BankSavedSchema });
}
