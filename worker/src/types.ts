export type Verdict =
  | 'はい'
  | 'おそらくはい'
  | 'わからない'
  | 'おそらくいいえ'
  | 'いいえ'
  | '関係ない';

export interface HistoryItem {
  turn: number;
  question: string;
  verdict: Verdict;
  confidence: number;
}

export interface Env {
  GEMINI_API_KEY: string; // Secret（wrangler secret put）
  ALLOWED_ORIGIN: string;
  MAX_QUESTION_CHARS: string;
  MAX_QUESTIONS_PER_GAME: string;
  RATE_LIMIT_PER_MIN: string;
  DAILY_REQUEST_LIMIT: string;
  RELEVANCE_THRESHOLD: string;
  USAGE_KV?: KVNamespace;
}