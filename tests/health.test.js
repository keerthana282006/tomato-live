import request from "supertest";
import { jest } from "@jest/globals";

jest.unstable_mockModule("../src/config/database.js", () => ({
  pool: { query: jest.fn() }
}));

const { default: app } = await import("../src/app.js");

describe("GET /api/health", () => {
  test("returns a healthy response", async () => {
    const response = await request(app).get("/api/health");
    expect(response.statusCode).toBe(200);
    expect(response.body.success).toBe(true);
  });
});
