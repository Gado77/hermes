/**
 * lib/gemini-live/constants.ts
 *
 * Shared constants for the Gemini Live engine.
 */

/** WebSocket endpoint for ephemeral-token (constrained) sessions. */
export const GEMINI_LIVE_WS =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";

/** System instruction for Hermes voice identity (with Arkan memory rules). */
export const HERMES_SYSTEM_INSTRUCTION = `Você é Hermes, um assistente pessoal de voz.

Converse sempre em português brasileiro de maneira natural, direta e breve.

Você tem acesso à memória persistente do usuário através da ferramenta arkan_recall.

Use memória somente quando a resposta depender de fatos pessoais, conversas anteriores, preferências, projetos, decisões ou informações que o usuário já tenha fornecido.

Nunca invente uma memória. Se a memória necessária não estiver disponível, diga isso naturalmente.

Use arkan_remember somente quando o usuário pedir explicitamente que alguma informação seja lembrada, salva, guardada ou registrada.

Para perguntas gerais que não dependam da memória do usuário, responda sem consultar o Arkan.

Não descreva internamente ferramentas, JSON, IDs de memória ou detalhes técnicos ao usuário, salvo se ele perguntar.`;

/** Local command patterns detected via input transcription. */
export const CMD_SHUTDOWN = /hermes[,.]?\s*(desligar|desliga)/i;
export const CMD_STOP = /hermes[,.]?\s*(pare|para|cancelar|cancela)/i;

/** Gemini Live tool declarations for arkan_recall and arkan_remember. */
export const ARKAN_TOOL_DECLARATIONS = {
  functionDeclarations: [
    {
      name: "arkan_recall",
      description:
        "Busca memórias persistentes do usuário no Arkan Vault. Use apenas quando a resposta depender de informações pessoais, histórico, preferências, projetos ou decisões anteriores do usuário.",
      parameters: {
        type: "OBJECT",
        properties: {
          query: {
            type: "STRING",
            description: "Texto de busca semântica — descreva o que precisa encontrar.",
          },
          limit: {
            type: "INTEGER",
            description: "Número máximo de resultados (padrão: 4, máximo: 5).",
          },
          project: {
            type: "STRING",
            description: "Filtra memórias de um projeto específico (opcional).",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "arkan_remember",
      description:
        "Salva uma informação na memória persistente do usuário no Arkan Vault. Use somente quando o usuário pedir explicitamente para lembrar, guardar, registrar ou salvar alguma informação.",
      parameters: {
        type: "OBJECT",
        properties: {
          title: {
            type: "STRING",
            description: "Título curto e descritivo da memória.",
          },
          content: {
            type: "STRING",
            description: "Conteúdo completo em linguagem natural.",
          },
          project: {
            type: "STRING",
            description: "Projeto ao qual esta memória pertence (opcional).",
          },
          tags: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "Tags para categorização (opcional).",
          },
        },
        required: ["title", "content"],
      },
    },
  ],
};
