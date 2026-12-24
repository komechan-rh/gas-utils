import { afterEach, describe, expect, it, vi } from "vitest";
import { askSlidesQuestion, buildQaRequestBody, SYSTEM_INSTRUCTION } from "./gemini-client";

describe("buildQaRequestBody", () => {
  it("systemInstruction・質問・スライド本文・responseSchemaを含むリクエスト本文を組み立てる", () => {
    const body = buildQaRequestBody("Wi-Fiのパスワードは?", "スライド本文");

    expect(body.systemInstruction).toEqual({ parts: [{ text: SYSTEM_INSTRUCTION }] });
    expect(body.contents).toEqual([
      {
        role: "user",
        parts: [
          {
            text: "<slides>\nスライド本文\n</slides>\n\n<question>\nWi-Fiのパスワードは?\n</question>",
          },
        ],
      },
    ]);
    expect(body.generationConfig).toEqual({
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          answer: { type: "STRING" },
          found: { type: "BOOLEAN" },
          slideNumbers: { type: "ARRAY", items: { type: "INTEGER" } },
        },
        required: ["answer", "found", "slideNumbers"],
      },
    });
  });
});

describe("askSlidesQuestion", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(statusCode: number, body: string) {
    const fetch = vi.fn(() => ({
      getResponseCode: () => statusCode,
      getContentText: () => body,
    }));
    const sleep = vi.fn();
    vi.stubGlobal("UrlFetchApp", { fetch });
    vi.stubGlobal("Utilities", { sleep });
    return { fetch, sleep };
  }

  function candidateBody(json: unknown) {
    return JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(json) }] } }],
    });
  }

  it("モデル名を含むURLとx-goog-api-keyヘッダーでGemini APIを呼び出す", () => {
    const { fetch } = stubFetch(
      200,
      candidateBody({ answer: "毎週月曜です。", found: true, slideNumbers: [3] }),
    );

    const result = askSlidesQuestion("ゴミ出しは何曜日?", "スライド本文", {
      apiKey: "dummy-key",
      model: "example-model",
    });

    expect(result).toEqual({ answer: "毎週月曜です。", found: true, slideNumbers: [3] });
    const [url, options] = fetch.mock.calls[0] as unknown as [
      string,
      GoogleAppsScript.URL_Fetch.URLFetchRequestOptions,
    ];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/example-model:generateContent",
    );
    expect(options.headers).toEqual({ "x-goog-api-key": "dummy-key" });
    expect(JSON.parse(options.payload as string).generationConfig.responseMimeType).toBe(
      "application/json",
    );
  });

  it("一時的なエラーの後に成功した場合は回答を返す", () => {
    const { fetch, sleep } = stubFetch(
      200,
      candidateBody({ answer: "回答", found: true, slideNumbers: [1] }),
    );
    fetch.mockReturnValueOnce({ getResponseCode: () => 503, getContentText: () => "overloaded" });

    const result = askSlidesQuestion("質問", "スライド本文", {
      apiKey: "dummy-key",
      model: "example-model",
    });

    expect(result.answer).toBe("回答");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("再試行しても解消しないエラーは3回で打ち切り、恒久的なエラーは再試行しない", () => {
    const config = { apiKey: "dummy-key", model: "example-model" };

    const temporary = stubFetch(503, "overloaded");
    expect(() => askSlidesQuestion("質問", "スライド本文", config)).toThrow("ステータス: 503");
    expect(temporary.fetch).toHaveBeenCalledTimes(3);

    const permanent = stubFetch(400, "bad request");
    expect(() => askSlidesQuestion("質問", "スライド本文", config)).toThrow("ステータス: 400");
    expect(permanent.fetch).toHaveBeenCalledTimes(1);
  });

  it("ステータスコードが2xx以外の場合はエラーを投げる", () => {
    stubFetch(429, "rate limited");

    expect(() =>
      askSlidesQuestion("質問", "スライド本文", { apiKey: "dummy-key", model: "example-model" }),
    ).toThrow("Gemini APIの呼び出しに失敗しました。ステータス: 429");
  });

  it("レスポンスのcandidatesが無い場合はエラーを投げる", () => {
    stubFetch(200, JSON.stringify({}));

    expect(() =>
      askSlidesQuestion("質問", "スライド本文", { apiKey: "dummy-key", model: "example-model" }),
    ).toThrow("Gemini APIのレスポンスからテキストを取得できませんでした。");
  });

  it("テキストがJSONとしてパースできない場合はエラーを投げる", () => {
    stubFetch(
      200,
      JSON.stringify({ candidates: [{ content: { parts: [{ text: "not-json" }] } }] }),
    );

    expect(() =>
      askSlidesQuestion("質問", "スライド本文", { apiKey: "dummy-key", model: "example-model" }),
    ).toThrow();
  });

  it("テキストのJSONが期待する型と異なる場合はエラーを投げる", () => {
    stubFetch(200, candidateBody({ answer: "回答", found: "yes", slideNumbers: [1] }));

    expect(() =>
      askSlidesQuestion("質問", "スライド本文", { apiKey: "dummy-key", model: "example-model" }),
    ).toThrow("Gemini APIのレスポンスの形式が不正です。");
  });
});
