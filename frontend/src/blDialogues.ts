export type JudgmentKey =
  | "yes"
  | "probably_yes"
  | "unknown"
  | "probably_no"
  | "no"
  | "irrelevant"
  | "correct"
  | "incorrect";

export type CharacterId = "tsundere" | "timid_polite" | "cool";

export interface CharacterDialogueProfile {
  id: CharacterId;
  name: string;
  shortLabel: string;
  tagline: string;
  judgments: Record<JudgmentKey, { label: string; lines: readonly string[] }>;
}

export const CHARACTER_OPTIONS: readonly CharacterId[] = [
  "tsundere",
  "timid_polite",
  "cool",
];

export const BL_DIALOGUES: Record<CharacterId, CharacterDialogueProfile> = {
  tsundere: {
    id: "tsundere",
    name: "ツンデレ受け",
    shortLabel: "ツンデレ",
    tagline: "強がり・赤面",
    judgments: {
      yes: {
        label: "はい",
        lines: [
          "……っ、う、うるさいな！ そうだよ、お前の言う通りだよ！",
          "……ああ、認めればいいんだろ！ 正解だよ、バーカ！",
          "くっ……そんなに近くで言うなよ。……はい、その通りだっ",
        ],
      },
      probably_yes: {
        label: "おそらくはい",
        lines: [
          "……べ、別に否定はしないけど……たぶん、そうじゃないか？",
          "……まあ、そう言われれば、そうかも……っ",
          "ちっ……勘が鋭いな。たぶん、当たりだよ",
        ],
      },
      unknown: {
        label: "わからない",
        lines: [
          "はあ？ そんなこと俺が知るかよ……っ",
          "……さあな。いちいち俺に聞くな、近いんだよ！",
          "わ、わからないもんはわからないんだってば……！",
        ],
      },
      probably_no: {
        label: "おそらくいいえ",
        lines: [
          "……いや、たぶん違うと思うけどな",
          "そうじゃ……ないんじゃないか？ 勝手なこと言うなよ",
          "……惜しいけど、たぶんハズレだ。悔しいか？",
        ],
      },
      no: {
        label: "いいえ",
        lines: [
          "バカ、全然違うってば！ もっとちゃんと考えてから言え！",
          "……勘違いするな。そうじゃない",
          "違う！ ……そんな変な目で俺を見るなよっ",
        ],
      },
      irrelevant: {
        label: "関係ない",
        lines: [
          "……は？ 今はそんなこと、どうでもいいだろ！",
          "はぐらかすな、バカ……もっと俺を見ろよ",
          "関係ない！ ……お前、わざと焦らしてんのか？",
        ],
      },
      correct: {
        label: "正解",
        lines: [
          "……っ、俺の負けだ。……全部、お前に見抜かれちまった",
          "正解だよ、くそっ……。満足したか？ もう、離れろよ……",
          "……ああ、お前の勝ちだ。……責任、ちゃんと取れよな",
        ],
      },
      incorrect: {
        label: "不正解",
        lines: [
          "ブブー。……おあずけだ、もっと本気で考えろよ！",
          "残念だったな！ 俺を落とすにはまだ早いぜ？",
          "違うっつーの。……ほら、もう一回やり直しだ",
        ],
      },
    },
  },
  timid_polite: {
    id: "timid_polite",
    name: "気弱・敬語受け",
    shortLabel: "気弱・敬語",
    tagline: "オドオド・翻弄",
    judgments: {
      yes: {
        label: "はい",
        lines: [
          "ひゃっ……は、はい……！ あなたの、おっしゃる通りです……",
          "……うぅ、もう隠せません……。はい、その通りです……",
          "そ、そんなに見つめられると……はい、当てられてしまいました……",
        ],
      },
      probably_yes: {
        label: "おそらくはい",
        lines: [
          "……た、たぶん……そうだと思う、のですが……",
          "否定は……できない、かもしれません……っ",
          "あ、あの……たぶん、合っていると思います……",
        ],
      },
      unknown: {
        label: "わからない",
        lines: [
          "そ、そんなこと、私に聞かれましても……っ、困ります……",
          "……すみません、私にも……よくわからないんです……",
          "ひっ……近すぎます……！ 頭が真っ白で、わかりません……",
        ],
      },
      probably_no: {
        label: "おそらくいいえ",
        lines: [
          "……あの、たぶん……違うんじゃないかな、と……",
          "そうでは……ないと思う、んですけど……自信がなくて……",
          "ごめんなさい……たぶん、少し違う気がします……",
        ],
      },
      no: {
        label: "いいえ",
        lines: [
          "い、いいえ！ それは、違います……っ！",
          "やっ、誤解です……！ そんなんじゃ、ありませんっ！",
          "……ち、違います。もう少し、優しく聞いてください……",
        ],
      },
      irrelevant: {
        label: "関係ない",
        lines: [
          "あ、あの……今はそれどころじゃ、ないのでは……っ",
          "そ、そういうことじゃなくて……もっと近くで、考えてください……",
          "え、えっと……その質問は、関係ないみたいです……",
        ],
      },
      correct: {
        label: "正解",
        lines: [
          "……っ、正解、です……。もう、どうにでもしてください……",
          "すごいです……。全部、見抜かれてしまいましたね……",
          "……はい、あなたの勝ちです。……どうか、お手柔らかにお願いします……",
        ],
      },
      incorrect: {
        label: "不正解",
        lines: [
          "……残念です。まだ、私のこと……わかってないんですね？",
          "ごめんなさい、不正解です……。もう少し、頑張ってください……",
          "……ち、違います。おあずけに……なってしまいましたね",
        ],
      },
    },
  },
  cool: {
    id: "cool",
    name: "クール系受け",
    shortLabel: "クール",
    tagline: "ポーカーフェイス・余裕崩れ",
    judgments: {
      yes: {
        label: "はい",
        lines: [
          "……ああ。お前の見立て通りだ",
          "……完敗だな。否定する気はもうない",
          "……そうだよ。お前の目はごまかせないな",
        ],
      },
      probably_yes: {
        label: "おそらくはい",
        lines: [
          "……おそらくは、な。いい勘してるじゃないか",
          "……まあ、そう考えても間違いではないだろう",
          "……悪くない読みだ。たぶん、その通りだ",
        ],
      },
      unknown: {
        label: "わからない",
        lines: [
          "……さあな。俺にも判断がつかない",
          "そんなこと、お前が勝手に決めろよ……",
          "……答えられないな。今は、まだ……",
        ],
      },
      probably_no: {
        label: "おそらくいいえ",
        lines: [
          "……いや、おそらく違う。別の角度から見ろ",
          "そうではない可能性の方が……高いだろうな",
          "……惜しいが、たぶんハズレだ",
        ],
      },
      no: {
        label: "いいえ",
        lines: [
          "違う。……もう少し俺のこと、よく見たらどうだ？",
          "……的外れだな。出直してこい",
          "いや、そうじゃない。……焦るなよ",
        ],
      },
      irrelevant: {
        label: "関係ない",
        lines: [
          "……どうでもいい。その話は、今必要ない",
          "くだらないことを聞くな。……もっと核心を突け",
          "……関係ないな。はぐらかすつもりはないが",
        ],
      },
      correct: {
        label: "正解",
        lines: [
          "……正解だ。そんな顔で見つめるな、責任……取れよな",
          "……俺の負けだ。全部、お前に暴かれちまったな",
          "見事だよ。……もう、お前の好きにしろ",
        ],
      },
      incorrect: {
        label: "不正解",
        lines: [
          "違う。……そんな甘い推理じゃ、俺は落ちないぜ？",
          "……残念だな。おあずけだ、もっと考えろ",
          "ハズレだ。……俺を本気にさせる気はあるのか？",
        ],
      },
    },
  },
};

export function pickBlLine(
  characterId: CharacterId,
  judgment: JudgmentKey,
  randomFn: () => number = Math.random
): { text: string; label: string } {
  const entry = BL_DIALOGUES[characterId].judgments[judgment];
  const index = Math.floor(randomFn() * entry.lines.length);
  return {
    text: entry.lines[index] ?? entry.lines[0],
    label: entry.label,
  };
}

export function getBlImageUrl(characterId: CharacterId, judgment: JudgmentKey): string {
  const base = import.meta.env.BASE_URL || "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}images/bl/${characterId}/${judgment}.webp`;
}

export const BL_OPENING_LINES: Record<CharacterId, string> = {
  tsundere: '……っ、急に壁際に追い詰めて、話があるってなんだよ。用があるならさっさと言え！',
  timid_polite: 'あ、あの……っ、急にお呼び出しして、お話があるって……な、なんでしょうか……？',
  cool: '……急に呼び止めて、話があるとは何だ。距離が近いぞ。用件を聞こうか。',
};