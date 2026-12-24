import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./gemini-client", () => ({ askSlidesQuestion: vi.fn() }));

import { askSlidesQuestion } from "./gemini-client";
import { composeAnswer, ERROR_MESSAGE, NOT_FOUND_MESSAGE, QA_VERDICT } from "./qa-answer";

describe("composeAnswer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  function stubProperties(properties: Record<string, string | null>) {
    vi.stubGlobal("PropertiesService", {
      getScriptProperties: () => ({ getProperty: (key: string) => properties[key] ?? null }),
    });
  }

  it("foundがtrueの場合は参照スライド番号付きの回答を返す", () => {
    stubProperties({ GEMINI_API_KEY: "dummy-key", GEMINI_MODEL: "example-model" });
    vi.mocked(askSlidesQuestion).mockReturnValue({
      answer: "毎週月曜にゴミ出しです。",
      found: true,
      slideNumbers: [3, 5],
    });

    const result = composeAnswer("ゴミ出しは何曜日?", "スライド本文");

    expect(result).toEqual({
      replyText: "毎週月曜にゴミ出しです。（参照: スライド 3, 5）",
      verdict: QA_VERDICT.ANSWERED,
      slideNumbers: [3, 5],
    });
    expect(askSlidesQuestion).toHaveBeenCalledWith("ゴミ出しは何曜日?", "スライド本文", {
      apiKey: "dummy-key",
      model: "example-model",
    });
  });

  it.each(["しおりのURLを教えて", "しおりのｕｒｌは？", "スライドのリンクをください"])(
    "しおりのURLを聞かれた場合はGeminiを呼ばずにURLを返す: %s",
    (question) => {
      stubProperties({ SLIDES_PRESENTATION_ID: "example-presentation-id" });

      expect(composeAnswer(question, "スライド本文")).toEqual({
        replyText:
          "しおりのURLはこちらです。\nhttps://docs.google.com/presentation/d/example-presentation-id/view",
        verdict: QA_VERDICT.ANSWERED,
        slideNumbers: [],
      });
      expect(askSlidesQuestion).not.toHaveBeenCalled();
    },
  );

  it.each(["しおりに門限は書いてありますか?", "入居申込みのURLを教えて"])(
    "しおりのURLを聞く質問でなければGeminiに質問する: %s",
    (question) => {
      stubProperties({ GEMINI_API_KEY: "dummy-key", GEMINI_MODEL: "example-model" });
      vi.mocked(askSlidesQuestion).mockReturnValue({
        answer: "回答本文",
        found: true,
        slideNumbers: [],
      });

      expect(composeAnswer(question, "スライド本文").replyText).toBe("回答本文");
    },
  );

  it("参照スライド番号が無い場合は参照表記を付けない", () => {
    stubProperties({ GEMINI_API_KEY: "dummy-key", GEMINI_MODEL: "example-model" });
    vi.mocked(askSlidesQuestion).mockReturnValue({
      answer: "回答本文",
      found: true,
      slideNumbers: [],
    });

    expect(composeAnswer("質問", "スライド本文").replyText).toBe("回答本文");
  });

  it("LINEの上限5000文字を超える場合は切り詰める", () => {
    stubProperties({ GEMINI_API_KEY: "dummy-key", GEMINI_MODEL: "example-model" });
    vi.mocked(askSlidesQuestion).mockReturnValue({
      answer: "あ".repeat(5100),
      found: true,
      slideNumbers: [],
    });

    const result = composeAnswer("質問", "スライド本文");

    expect(result.replyText.length).toBe(5000);
  });

  it("foundがfalseの場合は定型の記載なしメッセージを返す", () => {
    stubProperties({ GEMINI_API_KEY: "dummy-key", GEMINI_MODEL: "example-model" });
    vi.mocked(askSlidesQuestion).mockReturnValue({ answer: "", found: false, slideNumbers: [] });

    expect(composeAnswer("質問", "スライド本文")).toEqual({
      replyText: NOT_FOUND_MESSAGE,
      verdict: QA_VERDICT.NOT_FOUND,
      slideNumbers: [],
    });
  });

  it("Gemini呼び出しが例外を投げた場合は定型のエラーメッセージを返す", () => {
    stubProperties({ GEMINI_API_KEY: "dummy-key", GEMINI_MODEL: "example-model" });
    vi.mocked(askSlidesQuestion).mockImplementation(() => {
      throw new Error("ステータス: 429");
    });

    expect(composeAnswer("質問", "スライド本文")).toEqual({
      replyText: ERROR_MESSAGE,
      verdict: QA_VERDICT.ERROR,
      slideNumbers: [],
      errorDetail: "ステータス: 429",
    });
  });

  it("GEMINI_MODELが未設定の場合もエラーメッセージを返しAPIを呼ばない", () => {
    stubProperties({ GEMINI_API_KEY: "dummy-key" });

    expect(composeAnswer("質問", "スライド本文").verdict).toBe(QA_VERDICT.ERROR);
    expect(askSlidesQuestion).not.toHaveBeenCalled();
  });
});
