import { prisma } from "../db/client.js";

/**
 * 用户数据归属校验工具。
 *
 * 文档、对话、消息、评估用例都挂载在知识库下，因此统一通过知识库的
 * userId 判定归属。查询不到归属记录时返回 null，由路由层映射为 404，
 * 避免泄露资源是否存在。
 */

/** 查询归属于指定用户的知识库。 */
export function findOwnedKnowledgeBase(userId: string, knowledgeBaseId: string) {
  return prisma.knowledgeBase.findFirst({
    where: { id: knowledgeBaseId, userId },
  });
}

/** 查询归属于指定用户的文档（经由所属知识库判定）。 */
export function findOwnedDocument(userId: string, documentId: string) {
  return prisma.document.findFirst({
    where: { id: documentId, knowledgeBase: { userId } },
  });
}

/** 查询归属于指定用户的对话（经由所属知识库判定）。 */
export function findOwnedConversation(userId: string, conversationId: string) {
  return prisma.conversation.findFirst({
    where: { id: conversationId, knowledgeBase: { userId } },
  });
}

/** 查询归属于指定用户的消息（经由对话 → 知识库判定）。 */
export function findOwnedMessage(userId: string, messageId: string) {
  return prisma.message.findFirst({
    where: { id: messageId, conversation: { knowledgeBase: { userId } } },
  });
}
