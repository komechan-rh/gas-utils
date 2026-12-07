import { formatError } from "./error-format";

const LINE_REPLY_ENDPOINT = "https://api.line.me/v2/bot/message/reply";
const LINE_PROFILE_ENDPOINT = "https://api.line.me/v2/bot/profile";

function getChannelAccessToken_(): string {
  const token = PropertiesService.getScriptProperties().getProperty("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token) {
    throw new Error("LINE_CHANNEL_ACCESS_TOKEN がスクリプトプロパティに設定されていません。");
  }
  return token;
}

function replyTextMessage(replyToken: string, text: string): void {
  const options: GoogleAppsScript.URL_Fetch.URLFetchRequestOptions = {
    method: "post",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getChannelAccessToken_()}`,
    },
    payload: JSON.stringify({ replyToken, messages: [{ type: "text", text }] }),
    muteHttpExceptions: true,
  };

  const response = UrlFetchApp.fetch(LINE_REPLY_ENDPOINT, options);
  const statusCode = response.getResponseCode();

  if (statusCode !== 200) {
    throw new Error(
      `LINE API エラー: ステータスコード ${statusCode} - ${response.getContentText()}`,
    );
  }
  console.log("LINE返信完了。");
}

// 表示名はNotion記録の付加情報のため、取得に失敗しても返信処理自体は止めない。
function getUserDisplayName(userId: string): string {
  try {
    const response = UrlFetchApp.fetch(`${LINE_PROFILE_ENDPOINT}/${userId}`, {
      method: "get",
      headers: { Authorization: `Bearer ${getChannelAccessToken_()}` },
      muteHttpExceptions: true,
    });
    if (response.getResponseCode() !== 200) return "";

    const profile = JSON.parse(response.getContentText()) as { displayName?: unknown };
    return typeof profile.displayName === "string" ? profile.displayName : "";
  } catch (error) {
    console.error(`LINEプロフィールの取得に失敗しました。詳細: ${formatError(error)}`);
    return "";
  }
}

export { getUserDisplayName, replyTextMessage };
