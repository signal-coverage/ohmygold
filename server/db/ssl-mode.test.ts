import { describe, expect, it } from "vitest";
import { withExplicitSslMode } from "@/server/db/ssl-mode";

const base = "postgresql://owner:p%40ss@ep-quiet-sun-a1b2-pooler.c-1.us-east-2.aws.neon.tech/neondb";

describe("withExplicitSslMode", () => {
  it.each(["require", "prefer", "verify-ca"])("names verify-full where pg reads sslmode=%s as it and warns", (mode) => {
    expect(withExplicitSslMode(`${base}?sslmode=${mode}`)).toBe(`${base}?sslmode=verify-full`);
  });

  it("keeps the other parameters", () => {
    expect(withExplicitSslMode(`${base}?sslmode=require&channel_binding=require`)).toBe(`${base}?sslmode=verify-full&channel_binding=require`);
  });

  it.each([`${base}?sslmode=disable`, `${base}?sslmode=verify-full`, "postgres://owner:secret@localhost:5432/scratch"])("leaves %s as it is", (url) => {
    expect(withExplicitSslMode(url)).toBe(url);
  });

  it("respects a choice of libpq's own meaning", () => {
    const url = `${base}?uselibpqcompat=true&sslmode=require`;
    expect(withExplicitSslMode(url)).toBe(url);
  });
});
