const SLIDES_CACHE_KEY_PREFIX = "sharehouseQaSlides:";
const SLIDES_CACHE_SECONDS = 21600; // CacheServiceの最大値（6時間）
// 1キー100KB制限（日本語は1文字あたり最大3バイト程度）に収まるよう、文字数で分割する。
const SLIDES_CACHE_CHUNK_SIZE = 30000;

function getSlidesPresentationId_(): string {
  const id = PropertiesService.getScriptProperties().getProperty("SLIDES_PRESENTATION_ID");
  if (!id) {
    throw new Error("SLIDES_PRESENTATION_ID がスクリプトプロパティに設定されていません。");
  }
  return id;
}

function getSlidesUrl(): string {
  return `https://docs.google.com/presentation/d/${getSlidesPresentationId_()}/view`;
}

function extractShapeTexts_(slide: GoogleAppsScript.Slides.Slide): string[] {
  return slide
    .getShapes()
    .map((shape) => shape.getText().asString().trim())
    .filter((text) => text.length > 0);
}

function extractTableTexts_(slide: GoogleAppsScript.Slides.Slide): string[] {
  return slide
    .getTables()
    .map((table) => {
      const rows: string[] = [];
      for (let row = 0; row < table.getNumRows(); row++) {
        const cells: string[] = [];
        for (let column = 0; column < table.getNumColumns(); column++) {
          cells.push(table.getCell(row, column).getText().asString().trim());
        }
        rows.push(cells.join(" | "));
      }
      return rows.join("\n");
    })
    .filter((text) => text.length > 0);
}

// スピーカーノート未設定のスライドでは取得APIが例外を投げるため、取得できなければ空文字にする。
function extractSpeakerNotes_(slide: GoogleAppsScript.Slides.Slide): string {
  try {
    return slide.getNotesPage().getSpeakerNotesShape()?.getText().asString().trim() ?? "";
  } catch {
    return "";
  }
}

function extractSlidesContent(presentationId: string): string {
  const slides = SlidesApp.openById(presentationId).getSlides();

  return slides
    .map((slide, index) => {
      const sections = [
        `=== スライド ${index + 1} ===`,
        ...extractShapeTexts_(slide),
        ...extractTableTexts_(slide),
      ];
      const notes = extractSpeakerNotes_(slide);
      if (notes) sections.push(`--- スピーカーノート ---\n${notes}`);
      return sections.join("\n");
    })
    .join("\n\n");
}

function splitIntoChunks_(content: string, chunkSize: number): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < content.length; i += chunkSize) {
    chunks.push(content.slice(i, i + chunkSize));
  }
  return chunks.length > 0 ? chunks : [""];
}

function cacheSlidesContent_(content: string): void {
  const chunks = splitIntoChunks_(content, SLIDES_CACHE_CHUNK_SIZE);
  const values: Record<string, string> = {
    [`${SLIDES_CACHE_KEY_PREFIX}count`]: String(chunks.length),
  };
  chunks.forEach((chunk, index) => {
    values[`${SLIDES_CACHE_KEY_PREFIX}chunk:${index}`] = chunk;
  });
  CacheService.getScriptCache().putAll(values, SLIDES_CACHE_SECONDS);
}

function getCachedSlidesContent_(): string | null {
  const cache = CacheService.getScriptCache();
  const countValue = cache.get(`${SLIDES_CACHE_KEY_PREFIX}count`);
  const count = countValue ? Number(countValue) : Number.NaN;
  if (!Number.isInteger(count) || count <= 0) return null;

  const keys = Array.from(
    { length: count },
    (_, index) => `${SLIDES_CACHE_KEY_PREFIX}chunk:${index}`,
  );
  const cached = cache.getAll(keys);
  const chunks = keys.map((key) => cached[key]);
  if (chunks.some((chunk) => typeof chunk !== "string")) return null;

  return chunks.join("");
}

function clearSlidesContentCache_(): void {
  const cache = CacheService.getScriptCache();
  const countValue = cache.get(`${SLIDES_CACHE_KEY_PREFIX}count`);
  const count = countValue ? Number(countValue) : 0;

  const keys = [`${SLIDES_CACHE_KEY_PREFIX}count`];
  for (let i = 0; i < count; i++) keys.push(`${SLIDES_CACHE_KEY_PREFIX}chunk:${i}`);
  cache.removeAll(keys);
}

function getSlidesContent(): string {
  const cached = getCachedSlidesContent_();
  if (cached !== null) return cached;

  const content = extractSlidesContent(getSlidesPresentationId_());
  cacheSlidesContent_(content);
  return content;
}

// スライドを更新した後に手動実行し、キャッシュを捨てて取り直すためのGASエントリポイント。
function refreshSlideCache(): void {
  clearSlidesContentCache_();
  getSlidesContent();
  console.log("スライド本文のキャッシュを再取得しました。");
}

export {
  extractSlidesContent,
  getSlidesContent,
  getSlidesUrl,
  refreshSlideCache,
  SLIDES_CACHE_CHUNK_SIZE,
};
