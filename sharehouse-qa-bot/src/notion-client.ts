const NOTION_PAGES_ENDPOINT = "https://api.notion.com/v1/pages";
const NOTION_VERSION = "2022-06-28";
const RICH_TEXT_MAX_LENGTH = 2000;

const NOTION_PROPERTY = {
  QUESTION: "質問",
  ANSWER: "回答",
  VERDICT: "判定",
  SLIDE_NUMBERS: "参照スライド",
  USER_ID: "userId",
  DISPLAY_NAME: "表示名",
  OCCURRED_AT: "日時",
} as const;

type QaRecord = {
  question: string;
  answer: string;
  verdict: string;
  slideNumbersText: string;
  userId: string;
  displayName: string;
  occurredAt: Date;
};

function truncate_(text: string, maxLength: number): string {
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

function richText_(text: string) {
  return [{ text: { content: truncate_(text, RICH_TEXT_MAX_LENGTH) } }];
}

function buildNotionPageBody(record: QaRecord, databaseId: string) {
  return {
    parent: { database_id: databaseId },
    properties: {
      [NOTION_PROPERTY.QUESTION]: { title: richText_(record.question) },
      [NOTION_PROPERTY.ANSWER]: { rich_text: richText_(record.answer) },
      [NOTION_PROPERTY.VERDICT]: { select: { name: record.verdict } },
      [NOTION_PROPERTY.SLIDE_NUMBERS]: { rich_text: richText_(record.slideNumbersText) },
      [NOTION_PROPERTY.USER_ID]: { rich_text: richText_(record.userId) },
      [NOTION_PROPERTY.DISPLAY_NAME]: { rich_text: richText_(record.displayName) },
      [NOTION_PROPERTY.OCCURRED_AT]: { date: { start: record.occurredAt.toISOString() } },
    },
  };
}

function getNotionConfig_(): { token: string; databaseId: string } {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty("NOTION_TOKEN") || "";
  const databaseId = props.getProperty("NOTION_DATABASE_ID") || "";
  if (!token) throw new Error("NOTION_TOKEN がスクリプトプロパティに設定されていません。");
  if (!databaseId) {
    throw new Error("NOTION_DATABASE_ID がスクリプトプロパティに設定されていません。");
  }
  return { token, databaseId };
}

function recordQaToNotion(record: QaRecord): void {
  const { token, databaseId } = getNotionConfig_();
  const response = UrlFetchApp.fetch(NOTION_PAGES_ENDPOINT, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
    },
    payload: JSON.stringify(buildNotionPageBody(record, databaseId)),
    muteHttpExceptions: true,
  });

  const statusCode = response.getResponseCode();
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(
      `Notion APIの呼び出しに失敗しました。ステータス: ${statusCode}、詳細: ${response.getContentText()}`,
    );
  }
}

export type { QaRecord };
export { buildNotionPageBody, NOTION_PROPERTY, recordQaToNotion };
