import { afterEach, describe, expect, it, vi } from "vitest";
import { getUserDisplayName, replyTextMessage } from "./line-client";

describe("line-client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubServices(statusCode: number, contentText = "error-body") {
    vi.stubGlobal("PropertiesService", {
      getScriptProperties: () => ({ getProperty: () => "dummy-token" }),
    });
    const fetch = vi.fn(() => ({
      getResponseCode: () => statusCode,
      getContentText: () => contentText,
    }));
    vi.stubGlobal("UrlFetchApp", { fetch });

    return { fetch };
  }

  describe("replyTextMessage", () => {
    it("replyエンドポイントへリプライトークンとテキストを送る", () => {
      const { fetch } = stubServices(200);

      replyTextMessage("reply-token", "こんにちは");

      expect(fetch).toHaveBeenCalledWith("https://api.line.me/v2/bot/message/reply", {
        method: "post",
        headers: { "Content-Type": "application/json", Authorization: "Bearer dummy-token" },
        payload: JSON.stringify({
          replyToken: "reply-token",
          messages: [{ type: "text", text: "こんにちは" }],
        }),
        muteHttpExceptions: true,
      });
    });

    it("ステータスコードが200以外の場合はエラーを投げる", () => {
      stubServices(400);

      expect(() => replyTextMessage("reply-token", "こんにちは")).toThrow(
        "LINE API エラー: ステータスコード 400 - error-body",
      );
    });

    it("LINE_CHANNEL_ACCESS_TOKENが未設定の場合はAPIを呼ばずにエラーを投げる", () => {
      const { fetch } = stubServices(200);
      vi.stubGlobal("PropertiesService", {
        getScriptProperties: () => ({ getProperty: () => null }),
      });

      expect(() => replyTextMessage("reply-token", "こんにちは")).toThrow(
        "LINE_CHANNEL_ACCESS_TOKEN がスクリプトプロパティに設定されていません。",
      );
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe("getUserDisplayName", () => {
    it("プロフィールAPIからdisplayNameを取得する", () => {
      const { fetch } = stubServices(200, JSON.stringify({ displayName: "山田太郎" }));

      expect(getUserDisplayName("user-1")).toBe("山田太郎");
      expect(fetch).toHaveBeenCalledWith("https://api.line.me/v2/bot/profile/user-1", {
        method: "get",
        headers: { Authorization: "Bearer dummy-token" },
        muteHttpExceptions: true,
      });
    });

    it("ステータスコードが200以外の場合は空文字を返す", () => {
      stubServices(404, "not found");

      expect(getUserDisplayName("user-1")).toBe("");
    });

    it("レスポンスのdisplayNameが文字列でない場合は空文字を返す", () => {
      stubServices(200, JSON.stringify({ displayName: null }));

      expect(getUserDisplayName("user-1")).toBe("");
    });

    it("例外が発生した場合も空文字を返す", () => {
      vi.stubGlobal("PropertiesService", {
        getScriptProperties: () => ({ getProperty: () => "dummy-token" }),
      });
      vi.stubGlobal("UrlFetchApp", {
        fetch: vi.fn(() => {
          throw new Error("network error");
        }),
      });

      expect(getUserDisplayName("user-1")).toBe("");
    });
  });
});
