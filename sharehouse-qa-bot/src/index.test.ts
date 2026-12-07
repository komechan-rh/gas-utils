import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./line-webhook", () => ({
  handleLineWebhook: vi.fn(() => "line-response"),
}));
vi.mock("./slides-content", () => ({
  refreshSlideCache: vi.fn(),
}));

import { doPost, refreshSlideCache } from "./index";
import { handleLineWebhook } from "./line-webhook";

describe("GASエントリポイント", () => {
  it("refreshSlideCacheを定義する", () => {
    expect(refreshSlideCache).toBeTypeOf("function");
  });
});

describe("doPost", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  function stubServices(syncSecret: string) {
    const setProperties = vi.fn();
    const getProperty = vi.fn((key: string) => (key === "SYNC_SECRET" ? syncSecret : ""));
    vi.stubGlobal("PropertiesService", {
      getScriptProperties: () => ({ getProperty, setProperties }),
    });

    const output: { setMimeType: ReturnType<typeof vi.fn>; setContent: ReturnType<typeof vi.fn> } =
      {
        setMimeType: vi.fn(() => output),
        setContent: vi.fn(() => output),
      };
    vi.stubGlobal("ContentService", {
      createTextOutput: () => output,
      MimeType: { JSON: "JSON" },
    });

    return { setProperties, output };
  }

  function buildEvent(body: unknown) {
    return { postData: { contents: JSON.stringify(body) } } as GoogleAppsScript.Events.DoPost;
  }

  it("中継の署名付きボディをLINE Webhookに委譲する", () => {
    stubServices("correct-secret");
    const envelope = { body: '{"events":[]}', signature: "signature" };
    const e = buildEvent({ lineWebhook: envelope });

    const result = doPost(e);

    expect(handleLineWebhook).toHaveBeenCalledWith(envelope);
    expect(result).toBe("line-response");
  });

  it("旧形式のevents直送ではLINE Webhookに委譲しない", () => {
    const { output } = stubServices("correct-secret");

    doPost(buildEvent({ events: [{ type: "message" }] }));

    expect(handleLineWebhook).not.toHaveBeenCalled();
    expect(output.setContent).toHaveBeenCalledWith(
      JSON.stringify({ ok: false, error: "unauthorized" }),
    );
  });

  it("secret/propertiesを持つボディの場合はスクリプトプロパティ同期に委譲する", () => {
    const { setProperties, output } = stubServices("correct-secret");

    doPost(buildEvent({ secret: "correct-secret", properties: { GEMINI_MODEL: "example-model" } }));

    expect(handleLineWebhook).not.toHaveBeenCalled();
    expect(setProperties).toHaveBeenCalledWith({ GEMINI_MODEL: "example-model" }, false);
    expect(output.setContent).toHaveBeenCalledWith(JSON.stringify({ ok: true }));
  });

  it("不正なJSONの場合はエラーレスポンスを返し、どちらにも委譲しない", () => {
    const { output } = stubServices("correct-secret");

    doPost({ postData: { contents: "not-json" } } as GoogleAppsScript.Events.DoPost);

    expect(handleLineWebhook).not.toHaveBeenCalled();
    const [responseJson] = output.setContent.mock.calls[0] ?? [];
    expect(JSON.parse(responseJson as string)).toMatchObject({ ok: false });
  });
});
