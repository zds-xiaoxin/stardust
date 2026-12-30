import {
  ORG_WS_METHODS,
  type OrgResultCardInput,
  type OrgDispatchInput,
  type OrgAnswerDecisionInput,
  type OrgDeleteBotInput,
  type OrgDraftBotInput,
  type OrgUpsertBotInput,
  type OrgSetDutyActiveInput,
  type OrgRevokeDutyInput,
  type OrgConvertWorkItemInput,
  type OrgCancelWorkItemInput,
  type OrgImportLegacyBotsInput,
} from "@t3tools/contracts";
import { requestGuarded, subscribe } from "../rpc/client.ts";

export const organization = {
  getSnapshot: () => requestGuarded(ORG_WS_METHODS.getSnapshot, {}),
  subscribe: () => subscribe(ORG_WS_METHODS.subscribe, {}),
  previewAssignment: (input: OrgDispatchInput) =>
    requestGuarded(ORG_WS_METHODS.previewAssignment, input),
  dispatch: (input: OrgDispatchInput) => requestGuarded(ORG_WS_METHODS.dispatch, input),
  resultCard: (input: OrgResultCardInput) => requestGuarded(ORG_WS_METHODS.resultCard, input),
  answerDecision: (input: OrgAnswerDecisionInput) =>
    requestGuarded(ORG_WS_METHODS.answerDecision, input),
  deleteBot: (input: OrgDeleteBotInput) => requestGuarded(ORG_WS_METHODS.deleteBot, input),
  draftBot: (input: OrgDraftBotInput) => requestGuarded(ORG_WS_METHODS.draftBot, input),
  upsertBot: (input: OrgUpsertBotInput) => requestGuarded(ORG_WS_METHODS.upsertBot, input),
  setDutyActive: (input: OrgSetDutyActiveInput) =>
    requestGuarded(ORG_WS_METHODS.setDutyActive, input),
  revokeDuty: (input: OrgRevokeDutyInput) => requestGuarded(ORG_WS_METHODS.revokeDuty, input),
  convertWorkItem: (input: OrgConvertWorkItemInput) =>
    requestGuarded(ORG_WS_METHODS.convertWorkItem, input),
  cancelWorkItem: (input: OrgCancelWorkItemInput) =>
    requestGuarded(ORG_WS_METHODS.cancelWorkItem, input),
  importLegacyBots: (input: OrgImportLegacyBotsInput) =>
    requestGuarded(ORG_WS_METHODS.importLegacyBots, input),
};
