import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./line-client", () => ({
  replyTextMessage: vi.fn(),
  getUserDisplayName: vi.fn(() => "山田太郎"),
}));
vi.mock("./notion-client", () => ({ recordQaToNotion: vi.fn() }));
vi.mock("./qa-answer", () => ({ composeAnswer: vi.fn() }));
vi.mock("./slides-content", () => ({ getSlidesContent: vi.fn(() => "スライド本文") }));

import { getUserDisplayName, replyTextMessage } from "./line-client";
import { handleLineWebhook } from "./line-webhook";
import { recordQaToNotion } from "./notion-client";
import { composeAnswer } from "./qa-answer";
import { getSlidesContent } from "./slides-content";

const secret = "test-channel-secret";
const baseEvent = {
  type: "message",
  webhookEventId: "event-1",
  replyToken: "reply-1",
  source: { type: "user", userId: "user-1" },
  message: { type: "text", text: "ゴミ出しは何曜日ですか?" },
};

function envelope(events: unknown[] = [baseEvent]) {
  const body = JSON.stringify({ events });
  return { body, signature: `signature:${secret}:${body}` };
}

function createFakeCache() {
  const store = new Map<string, string>();
  return {
    get: (key: string) => store.get(key) ?? null,
    put: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

beforeEach(() => {
  vi.mocked(composeAnswer).mockReturnValue({
    replyText: "毎週月曜です。",
    verdict: "回答済",
    slideNumbers: [3],
  });
  vi.stubGlobal("PropertiesService", {
    getScriptProperties: () => ({
      getProperty: (key: string) => ({ LINE_CHANNEL_SECRET: secret })[key],
    }),
  });
  vi.stubGlobal("Utilities", {
    Charset: { UTF_8: "utf8" },
    computeHmacSha256Signature: (body: string, key: string) => `signature:${key}:${body}`,
    base64Encode: (value: string) => value,
  });
  // 実際のScriptCacheは呼び出しをまたいで状態を保持するため、同一インスタンスを返す。
  const cache = createFakeCache();
  vi.stubGlobal("CacheService", { getScriptCache: () => cache });
  vi.stubGlobal("ContentService", {
    MimeType: { JSON: "json" },
    createTextOutput: () => {
      const output = {
        setMimeType: () => output,
        setContent: (s: string) => {
          Object.assign(output, JSON.parse(s));
          return output;
        },
      };
      return output;
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("LINE webhook authentication", () => {
  it.each([
    null,
    {},
    { body: "{}" },
    { ...envelope(), signature: "forged" },
    { ...envelope(), body: `${envelope().body} ` },
  ])("欠落・偽造・改ざんされた署名を拒否する: %j", (input) => {
    expect(handleLineWebhook(input)).toMatchObject({ ok: false });
    expect(composeAnswer).not.toHaveBeenCalled();
    expect(replyTextMessage).not.toHaveBeenCalled();
  });

  it("チャネルシークレット未設定では拒否する", () => {
    vi.stubGlobal("PropertiesService", {
      getScriptProperties: () => ({ getProperty: () => null }),
    });

    handleLineWebhook(envelope());

    expect(replyTextMessage).not.toHaveBeenCalled();
  });

  it("LINEの疎通確認イベント(空配列)を受け付ける", () => {
    expect(handleLineWebhook(envelope([]))).toMatchObject({ ok: true });
    expect(composeAnswer).not.toHaveBeenCalled();
  });
});

describe("対象イベントの判定", () => {
  it.each([
    { ...baseEvent, source: { type: "group", groupId: "g1" } },
    { ...baseEvent, message: { type: "sticker" } },
    { ...baseEvent, replyToken: undefined },
    { ...baseEvent, webhookEventId: undefined },
    { ...baseEvent, webhookEventId: "invalid event id!" },
  ])("対象外イベントは無視する: %j", (event) => {
    handleLineWebhook(envelope([event]));

    expect(composeAnswer).not.toHaveBeenCalled();
    expect(replyTextMessage).not.toHaveBeenCalled();
  });

  it("1対1トークのテキストメッセージを処理する", () => {
    handleLineWebhook(envelope());

    expect(getSlidesContent).toHaveBeenCalledOnce();
    expect(composeAnswer).toHaveBeenCalledWith("ゴミ出しは何曜日ですか?", "スライド本文");
    expect(replyTextMessage).toHaveBeenCalledWith("reply-1", "毎週月曜です。");
  });
});

describe("重複除去", () => {
  it("同じwebhookEventIdのイベントは2回目以降処理しない", () => {
    handleLineWebhook(envelope());
    handleLineWebhook(envelope());

    expect(composeAnswer).toHaveBeenCalledTimes(1);
    expect(replyTextMessage).toHaveBeenCalledTimes(1);
  });
});

describe("返信文の分岐", () => {
  it("found=trueの場合はcomposeAnswerの返信文をそのまま返信する", () => {
    vi.mocked(composeAnswer).mockReturnValue({
      replyText: "毎週月曜です。（参照: スライド 3）",
      verdict: "回答済",
      slideNumbers: [3],
    });

    handleLineWebhook(envelope());

    expect(replyTextMessage).toHaveBeenCalledWith("reply-1", "毎週月曜です。（参照: スライド 3）");
  });

  it("found=falseの場合は記載なしメッセージを返信する", () => {
    vi.mocked(composeAnswer).mockReturnValue({
      replyText: "スライドに記載がないため、管理人に確認します。",
      verdict: "記載なし",
      slideNumbers: [],
    });

    handleLineWebhook(envelope());

    expect(replyTextMessage).toHaveBeenCalledWith(
      "reply-1",
      "スライドに記載がないため、管理人に確認します。",
    );
  });

  it("Geminiエラーの場合は定型文だけを返信し、失敗理由はNotionにのみ残す", () => {
    vi.mocked(composeAnswer).mockReturnValue({
      replyText: "現在回答できません。時間をおいてもう一度お試しください。",
      verdict: "エラー",
      slideNumbers: [],
      errorDetail: "ステータス: 503",
    });

    handleLineWebhook(envelope());

    expect(replyTextMessage).toHaveBeenCalledWith(
      "reply-1",
      "現在回答できません。時間をおいてもう一度お試しください。",
    );
    expect(recordQaToNotion).toHaveBeenCalledWith(
      expect.objectContaining({
        answer:
          "現在回答できません。時間をおいてもう一度お試しください。\n\n[エラー詳細] ステータス: 503",
      }),
    );
  });
});

describe("Notion記録", () => {
  it("Notionへの記録が失敗しても返信は送られ、doPostは例外を投げない", () => {
    vi.mocked(recordQaToNotion).mockImplementation(() => {
      throw new Error("Notion API error");
    });

    expect(() => handleLineWebhook(envelope())).not.toThrow();
    expect(replyTextMessage).toHaveBeenCalledWith("reply-1", "毎週月曜です。");
  });

  it("表示名を取得してNotionへ記録する", () => {
    handleLineWebhook(envelope());

    expect(getUserDisplayName).toHaveBeenCalledWith("user-1");
    expect(recordQaToNotion).toHaveBeenCalledWith({
      question: "ゴミ出しは何曜日ですか?",
      answer: "毎週月曜です。",
      verdict: "回答済",
      slideNumbersText: "3",
      userId: "user-1",
      displayName: "山田太郎",
      occurredAt: expect.any(Date),
    });
  });
});
