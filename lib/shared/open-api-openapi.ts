const bearerAuth = { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "token" } } as const;

const promptRequest = {
  required: true,
  content: {
    "application/json": {
      schema: {
        type: "object",
        required: ["prompt"],
        properties: {
          prompt: { type: "string", minLength: 1, description: "Task text for the agent." },
          mode: {
            type: "string",
            enum: ["steer", "follow_up"],
            description: "steer steers a running task; follow_up queues after it.",
          },
        },
      },
    },
  },
} as const;

const statusResponse = {
  type: "object",
  properties: {
    isRunning: { type: "boolean" },
    phase: { type: ["string", "null"], enum: [null, "streaming", "compacting", "permission_gate"] },
    lastAssistantMessage: {
      type: ["object", "null"],
      properties: {
        text: { type: ["string", "null"] },
        stopReason: { type: ["string", "null"] },
        error: { type: ["string", "null"] },
      },
    },
    contextUsage: {
      type: ["object", "null"],
      properties: {
        percent: { type: ["number", "null"] },
        contextWindow: { type: "integer" },
        tokens: { type: ["integer", "null"] },
      },
    },
  },
} as const;

const jsonResponse = (schema: object) => ({
  "application/json": { schema },
});

export function openApiSpec(): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: "Pi Work Open API",
      version: "1.0.0",
      description: "Drive a Pi Work agent session over HTTP. Every request needs the project token as a Bearer token.",
    },
    servers: [{ url: "/" }],
    components: {
      securitySchemes: bearerAuth,
      schemas: {
        error: { type: "object", properties: { error: { type: "string" } } },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      "/api/open/prompt": {
        post: {
          summary: "Send a task to the agent",
          requestBody: promptRequest,
          responses: {
            "202": {
              description: "Accepted; the response says whether the task was dispatched or queued.",
              content: jsonResponse({
                type: "object",
                properties: { dispatched: { type: "string", enum: ["prompt", "steer", "follow_up"] } },
              }),
            },
            "400": {
              description: "Invalid request body",
              content: jsonResponse({ $ref: "#/components/schemas/error" }),
            },
            "401": {
              description: "Missing or invalid token",
              content: jsonResponse({ $ref: "#/components/schemas/error" }),
            },
            "500": {
              description: "Failed to start the session or dispatch the task",
              content: jsonResponse({ $ref: "#/components/schemas/error" }),
            },
            "504": {
              description: "Queued task timed out",
              content: jsonResponse({ $ref: "#/components/schemas/error" }),
            },
          },
        },
      },
      "/api/open/status": {
        get: {
          summary: "Check the current task status",
          responses: {
            "200": {
              description: "Current session snapshot; idle shape when no session exists.",
              content: jsonResponse(statusResponse),
            },
            "401": {
              description: "Missing or invalid token",
              content: jsonResponse({ $ref: "#/components/schemas/error" }),
            },
          },
        },
      },
      "/api/open/abort": {
        post: {
          summary: "Abort the current task",
          responses: {
            "200": {
              description: "Whether a running task was aborted.",
              content: jsonResponse({ type: "object", properties: { aborted: { type: "boolean" } } }),
            },
            "401": {
              description: "Missing or invalid token",
              content: jsonResponse({ $ref: "#/components/schemas/error" }),
            },
          },
        },
      },
    },
  };
}
