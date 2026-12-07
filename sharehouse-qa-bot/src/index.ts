import { respondJson, syncScriptProperties } from "shared/script-properties-sync";
import { handleLineWebhook } from "./line-webhook";
import { refreshSlideCache } from "./slides-content";

function doPost(e: GoogleAppsScript.Events.DoPost): GoogleAppsScript.Content.TextOutput {
  let body: unknown;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (error) {
    return respondJson({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  // GASでは署名ヘッダーを取得できないため、中継が包んだ本文と署名を検証する。
  // events直送ではコマンドを実行しない。
  if (body && typeof body === "object" && "lineWebhook" in body) {
    return handleLineWebhook((body as { lineWebhook: unknown }).lineWebhook);
  }

  return respondJson(
    syncScriptProperties(body as { secret?: string; properties?: Record<string, string> }),
  );
}

export { doPost, refreshSlideCache };
