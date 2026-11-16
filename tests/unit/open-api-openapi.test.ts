import { describe, expect, it } from "vitest";
import { openApiSpec } from "@/lib/shared/open-api-openapi";

describe("openApiSpec", () => {
  it("is a valid OpenAPI 3.1 document with bearer auth", () => {
    const spec = openApiSpec();
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.components).toMatchObject({
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
      schemas: { error: { type: "object" } },
    });
    expect(spec.security).toEqual([{ bearerAuth: [] }]);
  });

  it("documents every open endpoint", () => {
    const paths = openApiSpec().paths as Record<string, Record<string, unknown>>;
    expect(Object.keys(paths).sort()).toEqual(["/api/open/abort", "/api/open/prompt", "/api/open/status"]);
    expect(paths["/api/open/prompt"].post).toMatchObject({ requestBody: { required: true } });
    expect(paths["/api/open/status"].get).toBeDefined();
    expect(paths["/api/open/abort"].post).toBeDefined();
  });

  it("references the error schema from error responses", () => {
    const spec = openApiSpec() as { paths: Record<string, Record<string, { responses: Record<string, unknown> }>> };
    for (const path of Object.keys(spec.paths)) {
      const responses = spec.paths[path].post?.responses ?? spec.paths[path].get?.responses;
      expect(responses["401"]).toMatchObject({
        content: { "application/json": { schema: { $ref: "#/components/schemas/error" } } },
      });
    }
  });
});
