import { describe, expect, it } from "vitest";
import { formatError } from "./error-format";

describe("formatError", () => {
  it("Errorインスタンスはスタックトレースを優先して返す", () => {
    const error = new Error("something failed");
    expect(formatError(error)).toBe(error.stack);
  });

  it("文字列や未知の値はString変換して返す", () => {
    expect(formatError("plain message")).toBe("plain message");
    expect(formatError(42)).toBe("42");
  });

  it("falsyな値は「不明なエラー」を返す", () => {
    expect(formatError(null)).toBe("不明なエラー");
    expect(formatError(undefined)).toBe("不明なエラー");
  });
});
