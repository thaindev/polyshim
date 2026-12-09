// Documents the OpenAPI tool's tests read: a small OpenAPI 3 one and a Swagger 2 one.

export const PETSTORE_3 = {
  openapi: "3.0.3",
  info: { title: "Petstore", version: "1.2.0" },
  servers: [{ url: "https://{env}.example.com/v1", variables: { env: { default: "api" } } }],
  tags: [{ name: "pets" }, { name: "store" }],
  security: [{ bearer: [] }],
  paths: {
    "/pets": {
      get: {
        tags: ["pets"],
        summary: "List pets",
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1 } },
          { $ref: "#/components/parameters/Trace" },
        ],
        responses: { "200": { description: "The pets", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/Pet" } } } } } },
      },
      post: {
        tags: ["pets"],
        requestBody: { $ref: "#/components/requestBodies/NewPet" },
        responses: { "201": { description: "Created" }, default: { $ref: "#/components/responses/Error" } },
      },
    },
    "/pets/{petId}": {
      parameters: [{ name: "petId", in: "path", required: true, schema: { type: "integer" } }],
      delete: { deprecated: true, security: [{ key: [] }], responses: { "204": { description: "Gone" } } },
    },
    "/health": { get: { responses: { "200": { description: "OK", content: { "text/plain": { example: "ok" } } } } } },
  },
  components: {
    parameters: { Trace: { name: "X-Trace", in: "header", required: true, schema: { type: "string" }, example: "abc" } },
    requestBodies: {
      NewPet: {
        required: true,
        content: { "application/xml": {}, "application/json": { schema: { $ref: "#/components/schemas/Pet" }, examples: { cat: { value: { name: "Tom" } } } } },
      },
    },
    responses: { Error: { description: "Error", content: { "application/problem+json": { schema: { type: "object", properties: { message: { type: "string" } } } } } } },
    schemas: {
      Pet: { type: "object", required: ["id", "name"], properties: { id: { type: "integer" }, name: { type: "string" }, tag: { type: "string", nullable: true } } },
    },
    securitySchemes: { bearer: { type: "http", scheme: "bearer" }, key: { type: "apiKey", in: "header", name: "X-API-Key" } },
  },
};

export const PETSTORE_2 = {
  swagger: "2.0",
  info: { title: "Old store", version: "1" },
  host: "petstore.example.com",
  basePath: "/v2",
  schemes: ["http", "https"],
  consumes: ["application/json"],
  securityDefinitions: { basic: { type: "basic" } },
  paths: {
    "/pets": {
      post: {
        security: [{ basic: [] }],
        parameters: [{ name: "body", in: "body", required: true, schema: { $ref: "#/definitions/Pet" } }],
        responses: { "200": { description: "OK", schema: { $ref: "#/definitions/Pet" } } },
      },
    },
    "/pets/{id}/photo": {
      post: {
        parameters: [
          { name: "id", in: "path", required: true, type: "string" },
          { name: "file", in: "formData", type: "file", required: true },
          { name: "caption", in: "formData", type: "string" },
        ],
        responses: { "200": { description: "OK" } },
      },
    },
  },
  definitions: { Pet: { type: "object", properties: { name: { type: "string" } } } },
};
