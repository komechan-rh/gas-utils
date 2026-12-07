import { afterEach, describe, expect, it, vi } from "vitest";
import { buildNotionPageBody, recordQaToNotion } from "./notion-client";

describe("buildNotionPageBody", () => {
  it("定義済みのプロパティ名でページ本文を組み立てる", () => {
    const occurredAt = new Date("2026-06-01T10:00:00+09:00");

    const body = buildNotionPageBody(
      {
        question: "ゴミ出しは何曜日?",
        answer: "毎週月曜です。",
        verdict: "回答済",
        slideNumbersText: "3, 5",
        userId: "user-1",
        displayName: "山田太郎",
        occurredAt,
      },
      "database-1",
    );

    expect(body).toEqual({
      parent: { database_id: "database-1" },
      properties: {
        質問: { title: [{ text: { content: "ゴミ出しは何曜日?" } }] },
        回答: { rich_text: [{ text: { content: "毎週月曜です。" } }] },
        判定: { select: { name: "回答済" } },
        参照スライド: { rich_text: [{ text: { content: "3, 5" } }] },
        userId: { rich_text: [{ text: { content: "user-1" } }] },
        表示名: { rich_text: [{ text: { content: "山田太郎" } }] },
        日時: { date: { start: occurredAt.toISOString() } },
      },
    });
  });

  it("rich_text・titleは2000文字で切り詰める", () => {
    const longText = "あ".repeat(2100);

    const body = buildNotionPageBody(
      {
        question: longText,
        answer: longText,
        verdict: "回答済",
        slideNumbersText: "",
        userId: "",
        displayName: "",
        occurredAt: new Date(),
      },
      "database-1",
    );

    expect(body.properties.質問.title[0].text.content.length).toBe(2000);
    expect(body.properties.回答.rich_text[0].text.content.length).toBe(2000);
  });
});

describe("recordQaToNotion", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubServices(statusCode: number, overrides: Record<string, string | null> = {}) {
    const defaults: Record<string, string> = {
      NOTION_TOKEN: "dummy-token",
      NOTION_DATABASE_ID: "database-1",
    };
    const properties = { ...defaults, ...overrides };
    vi.stubGlobal("PropertiesService", {
      getScriptProperties: () => ({ getProperty: (key: string) => properties[key] ?? null }),
    });
    const fetch = vi.fn(() => ({
      getResponseCode: () => statusCode,
      getContentText: () => "error-body",
    }));
    vi.stubGlobal("UrlFetchApp", { fetch });
    return { fetch };
  }

  it("Notion-VersionヘッダーとBearerトークンを付けてページ作成APIを呼ぶ", () => {
    const { fetch } = stubServices(200);

    recordQaToNotion({
      question: "質問",
      answer: "回答",
      verdict: "回答済",
      slideNumbersText: "1",
      userId: "user-1",
      displayName: "表示名",
      occurredAt: new Date("2026-06-01T00:00:00Z"),
    });

    expect(fetch).toHaveBeenCalledWith(
      "https://api.notion.com/v1/pages",
      expect.objectContaining({
        method: "post",
        headers: { Authorization: "Bearer dummy-token", "Notion-Version": "2022-06-28" },
      }),
    );
  });

  it("ステータスコードが2xx以外の場合はエラーを投げる", () => {
    stubServices(400);

    expect(() =>
      recordQaToNotion({
        question: "質問",
        answer: "回答",
        verdict: "回答済",
        slideNumbersText: "",
        userId: "",
        displayName: "",
        occurredAt: new Date(),
      }),
    ).toThrow("Notion APIの呼び出しに失敗しました。ステータス: 400");
  });

  it("NOTION_TOKEN・NOTION_DATABASE_IDが未設定の場合はAPIを呼ばずにエラーを投げる", () => {
    const { fetch } = stubServices(200, { NOTION_TOKEN: null });

    expect(() =>
      recordQaToNotion({
        question: "質問",
        answer: "回答",
        verdict: "回答済",
        slideNumbersText: "",
        userId: "",
        displayName: "",
        occurredAt: new Date(),
      }),
    ).toThrow("NOTION_TOKEN がスクリプトプロパティに設定されていません。");
    expect(fetch).not.toHaveBeenCalled();
  });
});
