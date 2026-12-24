import { formatError } from "./error-format";
import { askSlidesQuestion, type SlidesQaConfig } from "./gemini-client";
import { getSlidesUrl } from "./slides-content";

const QA_VERDICT = {
  ANSWERED: "回答済",
  NOT_FOUND: "記載なし",
  ERROR: "エラー",
} as const;
type QaVerdict = (typeof QA_VERDICT)[keyof typeof QA_VERDICT];

const LINE_TEXT_MAX_LENGTH = 5000;
const NOT_FOUND_MESSAGE = "スライドに記載がないため、管理人に確認します。";
const ERROR_MESSAGE = "現在回答できません。時間をおいてもう一度お試しください。";

type QaAnswer = {
  replyText: string;
  verdict: QaVerdict;
  slideNumbers: number[];
  errorDetail?: string;
};

function getGeminiConfig_(): SlidesQaConfig {
  const props = PropertiesService.getScriptProperties();
  const apiKey = props.getProperty("GEMINI_API_KEY") || "";
  const model = props.getProperty("GEMINI_MODEL") || "";
  if (!apiKey) throw new Error("GEMINI_API_KEY がスクリプトプロパティに設定されていません。");
  if (!model) throw new Error("GEMINI_MODEL がスクリプトプロパティに設定されていません。");
  return { apiKey, model };
}

function truncate_(text: string, maxLength: number): string {
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

function isSlidesUrlQuestion_(question: string): boolean {
  const normalized = question.normalize("NFKC");
  return /しおり|スライド/.test(normalized) && /url|リンク/i.test(normalized);
}

function composeAnswer(question: string, slidesContent: string): QaAnswer {
  try {
    // 生成AIにURLを書き写させると誤る恐れがあるため、Geminiを通さずに返す。
    if (isSlidesUrlQuestion_(question)) {
      return {
        replyText: `しおりのURLはこちらです。\n${getSlidesUrl()}`,
        verdict: QA_VERDICT.ANSWERED,
        slideNumbers: [],
      };
    }

    const result = askSlidesQuestion(question, slidesContent, getGeminiConfig_());

    if (!result.found) {
      return { replyText: NOT_FOUND_MESSAGE, verdict: QA_VERDICT.NOT_FOUND, slideNumbers: [] };
    }

    const reference =
      result.slideNumbers.length > 0 ? `（参照: スライド ${result.slideNumbers.join(", ")}）` : "";
    return {
      replyText: truncate_(`${result.answer}${reference}`, LINE_TEXT_MAX_LENGTH),
      verdict: QA_VERDICT.ANSWERED,
      slideNumbers: result.slideNumbers,
    };
  } catch (error) {
    console.error(`回答の生成に失敗しました。詳細: ${formatError(error)}`);
    return {
      replyText: ERROR_MESSAGE,
      verdict: QA_VERDICT.ERROR,
      slideNumbers: [],
      errorDetail: error instanceof Error ? error.message : String(error),
    };
  }
}

export type { QaAnswer, QaVerdict };
export { composeAnswer, ERROR_MESSAGE, NOT_FOUND_MESSAGE, QA_VERDICT };
