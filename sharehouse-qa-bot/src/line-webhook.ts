import { respondJson } from "shared/script-properties-sync";
import { formatError } from "./error-format";
import { getUserDisplayName, replyTextMessage } from "./line-client";
import { recordQaToNotion } from "./notion-client";
import { composeAnswer } from "./qa-answer";
import { getSlidesContent } from "./slides-content";

type LineWebhookEvent = {
  type: string;
  webhookEventId?: string;
  replyToken?: string;
  source?: { type?: string; userId?: string };
  message?: { type: string; text?: string };
};

type TargetLineWebhookEvent = LineWebhookEvent & {
  webhookEventId: string;
  replyToken: string;
  source: { type: string; userId?: string };
  message: { type: string; text: string };
};

const DEDUPE_CACHE_PREFIX = "sharehouseQaEvent:";
const DEDUPE_CACHE_SECONDS = 21600; // CacheServiceの最大値（6時間）
const WEBHOOK_EVENT_ID_PATTERN = /^[\w-]{1,128}$/;

// 中継を信頼せず、未加工の本文と署名をチャネルシークレットで再検証する。
function handleLineWebhook(envelope: unknown): GoogleAppsScript.Content.TextOutput {
  const channelSecret = PropertiesService.getScriptProperties().getProperty("LINE_CHANNEL_SECRET");
  const input = envelope as { body?: unknown; signature?: unknown } | null;
  if (!channelSecret || typeof input?.body !== "string" || typeof input.signature !== "string") {
    return respondJson({ ok: false, error: "unauthorized" });
  }
  const expected = Utilities.base64Encode(
    Utilities.computeHmacSha256Signature(input.body, channelSecret, Utilities.Charset.UTF_8),
  );
  if (!constantTimeEqual(expected, input.signature)) {
    return respondJson({ ok: false, error: "unauthorized" });
  }

  const body = JSON.parse(input.body) as { events?: LineWebhookEvent[] };
  if (!Array.isArray(body?.events)) return respondJson({ ok: false, error: "invalid events" });

  // 1件の失敗が他のイベントの処理に波及しないよう、イベントごとに区切って処理する。
  for (const event of body.events) {
    try {
      handleEvent(event);
    } catch (error) {
      console.error(`LINEイベントの処理に失敗しました。詳細: ${formatError(error)}`);
    }
  }
  return respondJson({ ok: true });
}

function isTargetEvent(event: LineWebhookEvent): event is TargetLineWebhookEvent {
  return (
    event?.type === "message" &&
    event.message?.type === "text" &&
    typeof event.message.text === "string" &&
    event.message.text.length > 0 &&
    event.source?.type === "user" &&
    typeof event.replyToken === "string" &&
    typeof event.webhookEventId === "string" &&
    WEBHOOK_EVENT_ID_PATTERN.test(event.webhookEventId)
  );
}

// 中継経由の再送で同じ質問に二重返信しないよう、webhookEventId単位で6時間記録する。
function claimWebhookEvent(webhookEventId: string): boolean {
  const cache = CacheService.getScriptCache();
  const key = `${DEDUPE_CACHE_PREFIX}${webhookEventId}`;
  if (cache.get(key)) return false;
  cache.put(key, "1", DEDUPE_CACHE_SECONDS);
  return true;
}

function handleEvent(event: LineWebhookEvent): void {
  if (!isTargetEvent(event)) return;
  if (!claimWebhookEvent(event.webhookEventId)) return;

  const question = event.message.text;
  const slidesContent = getSlidesContent();
  const { replyText, verdict, slideNumbers, errorDetail } = composeAnswer(question, slidesContent);

  // Notionへの記録が失敗しても利用者への返信は止めないよう、返信を先に送る。
  replyTextMessage(event.replyToken, replyText);

  const userId = event.source.userId ?? "";
  const displayName = userId ? getUserDisplayName(userId) : "";

  try {
    recordQaToNotion({
      question,
      // 匿名アクセスの実行ログはGASの画面で確認できないため、失敗理由はNotionに残す。
      answer: errorDetail ? `${replyText}\n\n[エラー詳細] ${errorDetail}` : replyText,
      verdict,
      slideNumbersText: slideNumbers.join(", "),
      userId,
      displayName,
      occurredAt: new Date(),
    });
  } catch (error) {
    console.error(`Notionへの記録に失敗しました。詳細: ${formatError(error)}`);
  }
}

function constantTimeEqual(expected: string, actual: string): boolean {
  if (expected.length !== actual.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++)
    difference |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  return difference === 0;
}

export { handleLineWebhook };
