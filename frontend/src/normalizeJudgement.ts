import { BL_DIALOGUES, type CharacterId, type JudgmentKey, pickBlLine } from "./blDialogues";

const JUDGMENT_ALIASES: Record<string, JudgmentKey> = {
  yes: "yes",
  はい: "yes",
  "はい。": "yes",
  "はい！": "yes",
  true: "yes",
  "○": "yes",

  probably_yes: "probably_yes",
  probablyyes: "probably_yes",
  "probably yes": "probably_yes",
  おそらくはい: "probably_yes",
  たぶんはい: "probably_yes",
  おそらくそう: "probably_yes",
  "△": "probably_yes",

  unknown: "unknown",
  unclear: "unknown",
  わからない: "unknown",
  分からない: "unknown",
  不明: "unknown",
  "？": "unknown",
  "?": "unknown",

  probably_no: "probably_no",
  probablyno: "probably_no",
  "probably no": "probably_no",
  おそらくいいえ: "probably_no",
  たぶんいいえ: "probably_no",
  おそらく違う: "probably_no",

  no: "no",
  いいえ: "no",
  "いいえ。": "no",
  "いいえ！": "no",
  false: "no",
  "×": "no",
  違う: "no",

  irrelevant: "irrelevant",
  unrelated: "irrelevant",
  関係ない: "irrelevant",
  関係ありません: "irrelevant",
  無関係: "irrelevant",
  "－": "irrelevant",
  "-": "irrelevant",

  correct: "correct",
  clear: "correct",
  正解: "correct",
  大正解: "correct",

  incorrect: "incorrect",
  wrong: "incorrect",
  miss: "incorrect",
  不正解: "incorrect",
  ハズレ: "incorrect",
  はずれ: "incorrect",
};

function normalizeRawString(raw: string): string {
  return raw
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^[【\[（(]+|[】\]）)]+$/g, "");
}

export function normalizeJudgment(
  raw: unknown,
  fallback: JudgmentKey = "unknown"
): JudgmentKey {
  if (typeof raw === "boolean") {
    return raw ? "yes" : "no";
  }
  if (typeof raw !== "string") {
    return fallback;
  }

  const key = normalizeRawString(raw);
  if (key in JUDGMENT_ALIASES) {
    return JUDGMENT_ALIASES[key];
  }

  if (key.includes("おそらくはい") || key.includes("probably_yes") || key.includes("probably yes")) {
    return "probably_yes";
  }
  if (key.includes("おそらくいいえ") || key.includes("probably_no") || key.includes("probably no")) {
    return "probably_no";
  }
  if (key.includes("関係ない") || key.includes("関係ありません") || key.includes("irrelevant")) {
    return "irrelevant";
  }
  if (key.includes("不正解") || key.includes("incorrect") || key.includes("wrong")) {
    return "incorrect";
  }
  if (key.includes("正解") || key.includes("correct")) {
    return "correct";
  }
  if (key.includes("わからない") || key.includes("分からない") || key.includes("unknown")) {
    return "unknown";
  }
  if (key.startsWith("はい") || key === "yes") {
    return "yes";
  }
  if (key.startsWith("いいえ") || key === "no") {
    return "no";
  }

  return fallback;
}

const STORAGE_KEY = "bl_character_id";

export function getCurrentCharacterId(): CharacterId {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved && saved in BL_DIALOGUES ? (saved as CharacterId) : "tsundere";
}

export function setCurrentCharacterId(characterId: CharacterId): void {
  localStorage.setItem(STORAGE_KEY, characterId);
}

export function renderJudgmentFromApi(
  apiVerdict: unknown,
  isFinalAnswer = false,
  characterId: CharacterId = getCurrentCharacterId()
) {
  const fallback: JudgmentKey = isFinalAnswer ? "incorrect" : "unknown";
  const judgment = normalizeJudgment(apiVerdict, fallback);
  return pickBlLine(characterId, judgment);
}