import { BankResponseSchema, QuestionBankSchema } from "@cediah/contracts";
import { forwardGuidedLearningRequest } from "@/lib/server/guided-learning-route";

const apiPath = "/v1/me/question-bank";

export function GET(request: Request) {
  return forwardGuidedLearningRequest({ apiPath, method: "GET", request, responseSchema: QuestionBankSchema });
}

export function POST(request: Request) {
  return forwardGuidedLearningRequest({ apiPath, method: "POST", request, responseSchema: BankResponseSchema });
}
