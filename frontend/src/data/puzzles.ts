import type { PuzzlePublic } from '../types';

export const PUZZLES: PuzzlePublic[] = [
  {
    id: 'turtle-soup-classic',
    title: 'ウミガメのスープ',
    difficulty: '初級',
    statement:
      'ある男がレストランで「ウミガメのスープ」を注文した。一口飲んだ男は、店員に「これは本当にウミガメのスープですか？」と尋ね、店員が「はい、そうです」と答えると、男は店を出て自ら命を絶ってしまった。なぜだろう？'
  },
  {
    id: 'elevator-rain',
    title: '10階のエレベーター',
    difficulty: '初級',
    statement:
      'ある男はマンションの10階に住んでいる。普段は出かけるときに1階までエレベーターで降り、帰ってくるときは7階で降りて残りは階段で上がる。しかし雨の日だけは10階まで直接エレベーターで上がる。なぜだろう？'
  },
  {
    id: 'ice-cabin',
    title: '密室の山小屋',
    difficulty: '中級',
    statement:
      '鍵のかかった木造の山小屋の中で、男が床に倒れて亡くなっていた。部屋の中には何もなく、窓もすべて閉まっていたが、男の足元の床だけ少し濡れていた。男はどうして亡くなったのだろう？'
  }
];