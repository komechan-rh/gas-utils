import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractSlidesContent,
  getSlidesContent,
  refreshSlideCache,
  SLIDES_CACHE_CHUNK_SIZE,
} from "./slides-content";

function fakeTextRange(text: string) {
  return { asString: () => text };
}

function fakeShape(text: string) {
  return { getText: () => fakeTextRange(text) };
}

function fakeTable(rows: string[][]) {
  return {
    getNumRows: () => rows.length,
    getNumColumns: () => rows[0]?.length ?? 0,
    getCell: (row: number, column: number) => ({ getText: () => fakeTextRange(rows[row][column]) }),
  };
}

function fakeSlide(options: {
  shapeTexts?: string[];
  tables?: string[][][];
  notes?: string | "throw";
}) {
  return {
    getShapes: () => (options.shapeTexts ?? []).map(fakeShape),
    getTables: () => (options.tables ?? []).map(fakeTable),
    getNotesPage: () => {
      if (options.notes === "throw") throw new Error("notes page not available");
      return {
        getSpeakerNotesShape: () =>
          options.notes ? { getText: () => fakeTextRange(options.notes as string) } : null,
      };
    },
  };
}

function createFakeCache() {
  const store = new Map<string, string>();
  return {
    get: vi.fn((key: string) => store.get(key) ?? null),
    put: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    putAll: vi.fn((values: Record<string, string>) => {
      for (const key of Object.keys(values)) store.set(key, values[key]);
    }),
    getAll: vi.fn((keys: string[]) => {
      const result: Record<string, string> = {};
      for (const key of keys) {
        const value = store.get(key);
        if (value !== undefined) result[key] = value;
      }
      return result;
    }),
    removeAll: vi.fn((keys: string[]) => {
      for (const key of keys) store.delete(key);
    }),
    store,
  };
}

describe("extractSlidesContent", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("スライド番号・シェイプ・表・スピーカーノートをまとめてテキスト化する", () => {
    const openById = vi.fn(() => ({
      getSlides: () => [
        fakeSlide({
          shapeTexts: ["共有スペースの利用時間"],
          tables: [
            [
              ["区分", "時間"],
              ["ゴミ出し", "毎週月曜"],
            ],
          ],
          notes: "住人向け補足",
        }),
        fakeSlide({ shapeTexts: ["Wi-Fiの設定方法"] }),
      ],
    }));
    vi.stubGlobal("SlidesApp", { openById });

    const content = extractSlidesContent("presentation-1");

    expect(openById).toHaveBeenCalledWith("presentation-1");
    expect(content).toContain("=== スライド 1 ===");
    expect(content).toContain("共有スペースの利用時間");
    expect(content).toContain("区分 | 時間");
    expect(content).toContain("ゴミ出し | 毎週月曜");
    expect(content).toContain("--- スピーカーノート ---\n住人向け補足");
    expect(content).toContain("=== スライド 2 ===");
    expect(content).toContain("Wi-Fiの設定方法");
  });

  it("スピーカーノート取得が例外を投げても処理を続ける", () => {
    vi.stubGlobal("SlidesApp", {
      openById: () => ({
        getSlides: () => [fakeSlide({ shapeTexts: ["本文"], notes: "throw" })],
      }),
    });

    const content = extractSlidesContent("presentation-1");

    expect(content).toContain("本文");
    expect(content).not.toContain("スピーカーノート");
  });

  it("空のシェイプ・表のテキストは除外する", () => {
    vi.stubGlobal("SlidesApp", {
      openById: () => ({
        getSlides: () => [fakeSlide({ shapeTexts: ["  ", "本文"] })],
      }),
    });

    const content = extractSlidesContent("presentation-1");

    expect(content.match(/本文/g)?.length).toBe(1);
  });
});

describe("getSlidesContent / refreshSlideCache", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubServices(
    cache: ReturnType<typeof createFakeCache>,
    openById: ReturnType<typeof vi.fn>,
  ) {
    vi.stubGlobal("PropertiesService", {
      getScriptProperties: () => ({
        getProperty: (key: string) => (key === "SLIDES_PRESENTATION_ID" ? "presentation-1" : null),
      }),
    });
    vi.stubGlobal("CacheService", { getScriptCache: () => cache });
    vi.stubGlobal("SlidesApp", { openById });
  }

  it("キャッシュが無い場合はスライドを取得してキャッシュする", () => {
    const cache = createFakeCache();
    const openById = vi.fn(() => ({ getSlides: () => [fakeSlide({ shapeTexts: ["本文"] })] }));
    stubServices(cache, openById);

    const content = getSlidesContent();

    expect(content).toContain("本文");
    expect(openById).toHaveBeenCalledTimes(1);
    expect(cache.putAll).toHaveBeenCalledOnce();
  });

  it("キャッシュがある場合はスライドを取得しない", () => {
    const cache = createFakeCache();
    const openById = vi.fn(() => ({ getSlides: () => [fakeSlide({ shapeTexts: ["本文"] })] }));
    stubServices(cache, openById);

    getSlidesContent();
    const content = getSlidesContent();

    expect(content).toContain("本文");
    expect(openById).toHaveBeenCalledTimes(1);
  });

  it("100KB制限を超えないよう複数チャンクに分割してキャッシュする", () => {
    const cache = createFakeCache();
    const longText = "あ".repeat(SLIDES_CACHE_CHUNK_SIZE + 10);
    const openById = vi.fn(() => ({ getSlides: () => [fakeSlide({ shapeTexts: [longText] })] }));
    stubServices(cache, openById);

    const content = getSlidesContent();

    expect(content).toContain(longText);
    expect(cache.store.get("sharehouseQaSlides:count")).toBe("2");
    expect(cache.store.has("sharehouseQaSlides:chunk:0")).toBe(true);
    expect(cache.store.has("sharehouseQaSlides:chunk:1")).toBe(true);
  });

  it("refreshSlideCacheはキャッシュを捨てて取り直す", () => {
    const cache = createFakeCache();
    const openById = vi.fn(() => ({ getSlides: () => [fakeSlide({ shapeTexts: ["本文"] })] }));
    stubServices(cache, openById);

    getSlidesContent();
    refreshSlideCache();

    expect(openById).toHaveBeenCalledTimes(2);
  });
});
