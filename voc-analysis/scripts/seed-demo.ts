/**
 * デモデータ投入スクリプト
 * 実行: npx tsx scripts/seed-demo.ts
 *
 * SaaS顧客満足度調査（NPS形式）のサンプルVoCデータを生成します。
 * 約60件の回答・自由記述コメントを含むデータセットを1つ作成します。
 */

import { PrismaClient } from "@prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import path from "path";

const adapter = new PrismaLibSql({
  url: `file:${path.resolve(process.cwd(), "dev.db")}`,
});
const prisma = new PrismaClient({ adapter });

const DEMO_USER_ID = "demo_user_001";

// --- デモデータ定義 ---

const DEMO_RESPONSES: Array<{
  respondentId: string;
  score: number;
  freeText: string;
  segment: string;
  tenure: string;
  plan: string;
}> = [
  // プロモーター（スコア9-10）
  { respondentId: "R001", score: 10, freeText: "UIが直感的で使いやすく、導入後すぐに活用できました。サポートチームの対応も非常に丁寧で助かりました。特にダッシュボードのカスタマイズ機能が気に入っています。", segment: "大企業", tenure: "2年以上", plan: "エンタープライズ" },
  { respondentId: "R002", score: 10, freeText: "分析レポートの自動生成機能が素晴らしいです。毎週の定例報告がほぼ自動化でき、大幅な工数削減につながりました。チーム全体での共有もスムーズです。", segment: "中小企業", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R003", score: 9, freeText: "データのリアルタイム更新が非常に便利です。営業チームが現場でもスマホから確認できるようになり、意思決定のスピードが上がりました。", segment: "大企業", tenure: "1〜2年", plan: "エンタープライズ" },
  { respondentId: "R004", score: 9, freeText: "料金に対して機能が充実していると感じます。類似サービスと比較してもコスパが高いです。APIも使いやすく、自社システムとの連携が簡単にできました。", segment: "スタートアップ", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R005", score: 9, freeText: "顧客セグメンテーション機能が特に優れています。RFM分析を自動で行ってくれるので、マーケティング施策の精度が上がりました。", segment: "中小企業", tenure: "2年以上", plan: "ビジネス" },
  { respondentId: "R006", score: 10, freeText: "オンボーディングの丁寧さに感動しました。専任のカスタマーサクセス担当者がついてくれて、導入後3ヶ月で業務改善の成果が出ました。継続利用を強くお勧めします。", segment: "大企業", tenure: "6ヶ月〜1年", plan: "エンタープライズ" },
  { respondentId: "R007", score: 9, freeText: "データ可視化の種類が豊富で、グラフのカスタマイズも細かくできます。非エンジニアでも使いこなせるのが良いです。定期レポートのメール送信機能も重宝しています。", segment: "中小企業", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R008", score: 10, freeText: "複数拠点のデータを一元管理できるようになり、経営陣への報告が劇的に楽になりました。エクセルから脱却できて本当に良かったです。", segment: "大企業", tenure: "2年以上", plan: "エンタープライズ" },
  { respondentId: "R009", score: 9, freeText: "検索機能が優秀で、膨大なデータからすぐに必要な情報を見つけられます。フィルター機能も細かく設定できるので、分析の自由度が高いです。", segment: "中小企業", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R010", score: 10, freeText: "チャットサポートの対応が早く、困ったときにすぐ解決できます。機能改善の要望も積極的に受け付けてくれて、ユーザーの声を大切にしていると感じます。", segment: "スタートアップ", tenure: "6ヶ月〜1年", plan: "スタータ" },

  // パッシブ（スコア7-8）
  { respondentId: "R011", score: 8, freeText: "基本的な機能は揃っていて使いやすいのですが、もう少しテンプレートの種類が増えると嬉しいです。エクスポート機能も改善してほしいです。", segment: "中小企業", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R012", score: 7, freeText: "概ね満足していますが、読み込みが遅くなることがあります。大量データを扱うときに特に重く感じます。パフォーマンス改善を期待しています。", segment: "大企業", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R013", score: 8, freeText: "使い始めは少し学習コストがかかりましたが、慣れると使いやすいです。チュートリアル動画がもっと充実すると良いと思います。", segment: "スタートアップ", tenure: "3〜6ヶ月", plan: "スタータ" },
  { respondentId: "R014", score: 7, freeText: "機能自体は良いのですが、UIが少し古く感じます。スマホからの操作性も改善してほしいです。PCでの作業が前提になっているように見えます。", segment: "中小企業", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R015", score: 8, freeText: "データのインポート機能は使いやすいです。ただ、エラーメッセージが分かりにくいことがあり、問題の原因特定に時間がかかることがあります。", segment: "大企業", tenure: "2年以上", plan: "エンタープライズ" },
  { respondentId: "R016", score: 7, freeText: "価格がもう少し安ければ継続しやすいです。機能面では概ね満足していますが、コスト意識の高い会社にはハードルが高いかもしれません。", segment: "スタートアップ", tenure: "3〜6ヶ月", plan: "スタータ" },
  { respondentId: "R017", score: 8, freeText: "権限管理機能が充実していて、部署ごとのアクセス制御ができるのは良いです。ただ、設定が複雑で管理者の負担が大きいと感じます。", segment: "大企業", tenure: "1〜2年", plan: "エンタープライズ" },
  { respondentId: "R018", score: 8, freeText: "サポートの質は高いのですが、ドキュメントの整備が追いついていない印象です。FAQをもっと充実させてほしいです。", segment: "中小企業", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R019", score: 7, freeText: "バックアップ・復元機能があれば安心して使えます。現状だとデータ消失のリスクが不安です。セキュリティ面での改善を期待しています。", segment: "中小企業", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R020", score: 8, freeText: "グラフの種類が豊富なのは良いですが、もう少しインタラクティブな操作ができると嬉しいです。ドリルダウン分析がもっと直感的にできると理想的です。", segment: "大企業", tenure: "2年以上", plan: "エンタープライズ" },

  // ディトラクター（スコア0-6）
  { respondentId: "R021", score: 5, freeText: "導入時のサポートが不十分でした。マニュアルが分かりにくく、設定に1ヶ月以上かかってしまいました。もっと丁寧なオンボーディングが必要だと思います。", segment: "中小企業", tenure: "3〜6ヶ月", plan: "ビジネス" },
  { respondentId: "R022", score: 4, freeText: "頻繁にシステムがダウンしていて業務に支障が出ています。先月だけで3回もアクセスできなくなりました。安定性の改善を強く求めます。", segment: "大企業", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R023", score: 3, freeText: "データのエクスポートがCSVしかできず、既存のシステムとの連携が難しいです。ExcelやAPIでのデータ取り出しに対応してほしいです。", segment: "大企業", tenure: "6ヶ月〜1年", plan: "エンタープライズ" },
  { respondentId: "R024", score: 5, freeText: "UIが複雑で、非エンジニアのスタッフが使いこなせていません。もっとシンプルで直感的な操作性にしてほしいです。研修コストが高くなっています。", segment: "中小企業", tenure: "3〜6ヶ月", plan: "ビジネス" },
  { respondentId: "R025", score: 2, freeText: "問い合わせへの返答が遅すぎます。緊急の問題でも返答に3日かかることがあり、ビジネスに悪影響が出ています。サポート体制の根本的な見直しが必要です。", segment: "スタートアップ", tenure: "3〜6ヶ月", plan: "スタータ" },
  { respondentId: "R026", score: 6, freeText: "機能は揃っているのですが、動作が重く生産性が下がっています。画面切り替えのたびに数秒待たされるのはストレスです。", segment: "中小企業", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R027", score: 4, freeText: "契約更新時に価格が大幅に値上がりし、事前の説明が不十分でした。透明性のある料金体系にしてほしいです。このままでは解約を検討しています。", segment: "スタートアップ", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R028", score: 5, freeText: "多言語対応が不十分です。海外拠点のスタッフが使えず、結局ツールが分かれてしまっています。英語UIの改善と多言語データへの対応をお願いします。", segment: "大企業", tenure: "1〜2年", plan: "エンタープライズ" },
  { respondentId: "R029", score: 3, freeText: "バグが多くて信頼性が低いです。計算結果がおかしいことがあり、数値を信用できません。品質管理を徹底してほしいです。", segment: "中小企業", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R030", score: 6, freeText: "ストレージの上限が厳しく、大量データを扱えません。プランを上げないといけないのですが、コストが見合わないと感じています。", segment: "中小企業", tenure: "6ヶ月〜1年", plan: "ビジネス" },

  // 追加の回答（多様なフィードバック）
  { respondentId: "R031", score: 9, freeText: "月次レポートの自動化で毎月10時間以上節約できています。投資対効果が非常に高いサービスです。", segment: "スタートアップ", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R032", score: 7, freeText: "全体的には満足ですが、通知機能がもう少し細かく設定できると良いです。重要なアラートと通常通知の区別がしにくいです。", segment: "大企業", tenure: "2年以上", plan: "エンタープライズ" },
  { respondentId: "R033", score: 5, freeText: "競合他社と比較したときに機能が劣っている部分があります。特にAI分析機能は大幅な改善が必要だと感じます。", segment: "大企業", tenure: "1〜2年", plan: "エンタープライズ" },
  { respondentId: "R034", score: 10, freeText: "導入から半年でROIが150%を達成しました。データドリブンな意思決定ができるようになり、会社全体の文化が変わりつつあります。", segment: "中小企業", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R035", score: 8, freeText: "ユーザーの追加や権限変更が簡単にできます。組織変更のたびに設定変更する手間が少ないのは助かります。", segment: "大企業", tenure: "2年以上", plan: "エンタープライズ" },
  { respondentId: "R036", score: 6, freeText: "機能は良いのですが、画面が情報過多で初心者には圧倒されます。シンプルモードと詳細モードを切り替えられるようにしてほしいです。", segment: "スタートアップ", tenure: "3〜6ヶ月", plan: "スタータ" },
  { respondentId: "R037", score: 9, freeText: "カスタムレポートの作成が柔軟にできます。経営陣向けと現場担当向けで異なる形式のレポートを簡単に作れるのが便利です。", segment: "大企業", tenure: "1〜2年", plan: "エンタープライズ" },
  { respondentId: "R038", score: 4, freeText: "ログイン認証が不便です。二要素認証の設定が複雑すぎて、社員から苦情が出ています。もっとシンプルなSSO対応をしてほしいです。", segment: "大企業", tenure: "6ヶ月〜1年", plan: "エンタープライズ" },
  { respondentId: "R039", score: 8, freeText: "データの更新頻度が高く、リアルタイムに近い分析ができます。日次バッチ処理から脱却できたのは大きな改善でした。", segment: "中小企業", tenure: "2年以上", plan: "ビジネス" },
  { respondentId: "R040", score: 7, freeText: "APIドキュメントが充実していて、エンジニアが独自のダッシュボードを構築しやすいです。ただ、レートリミットが厳しく困ることがあります。", segment: "スタートアップ", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R041", score: 3, freeText: "アップデート後に既存の設定が壊れることが2回ありました。バージョンアップの品質管理が不十分です。本番環境への影響を考えると怖くて更新できません。", segment: "大企業", tenure: "2年以上", plan: "エンタープライズ" },
  { respondentId: "R042", score: 9, freeText: "チームコラボレーション機能が優秀です。コメントやメモを残せるので、分析結果の共有・議論がツール内で完結します。", segment: "中小企業", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R043", score: 5, freeText: "データの削除が誤操作で簡単にできてしまうのが不安です。削除時の確認ステップを増やすか、ゴミ箱機能をつけてほしいです。", segment: "中小企業", tenure: "3〜6ヶ月", plan: "スタータ" },
  { respondentId: "R044", score: 10, freeText: "他のツールからの移行サポートが素晴らしかったです。データ移行を丁寧にサポートしてくれて、ダウンタイムゼロで乗り換えができました。", segment: "大企業", tenure: "6ヶ月〜1年", plan: "エンタープライズ" },
  { respondentId: "R045", score: 7, freeText: "日本語サポートが充実していて安心感があります。英語でしか対応しないSaaSが多い中、日本語で丁寧に対応してもらえるのは大きな差別化です。", segment: "中小企業", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R046", score: 6, freeText: "機能の追加頻度は高いのですが、説明なしに変わることが多く戸惑います。変更履歴やリリースノートをもっと分かりやすく告知してほしいです。", segment: "スタートアップ", tenure: "6ヶ月〜1年", plan: "スタータ" },
  { respondentId: "R047", score: 9, freeText: "予実管理との連携が便利です。売上データと顧客データを組み合わせた分析がワンクリックでできるのは他にないと思います。", segment: "大企業", tenure: "2年以上", plan: "エンタープライズ" },
  { respondentId: "R048", score: 4, freeText: "オフライン時に全く使えないのが不便です。ネットワーク障害時にデータの参照すらできないのは業務上リスクがあります。キャッシュ機能の実装をお願いします。", segment: "大企業", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R049", score: 8, freeText: "印刷・PDF出力機能が使いやすいです。経営会議用の資料をそのまま出力できるクオリティなので、別途資料作成の手間が減りました。", segment: "中小企業", tenure: "2年以上", plan: "ビジネス" },
  { respondentId: "R050", score: 7, freeText: "スマホアプリがあれば完璧です。外出先からデータを確認したいときにブラウザ経由では見づらいです。モバイルアプリの開発を期待しています。", segment: "スタートアップ", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R051", score: 10, freeText: "セキュリティ認証（ISO27001）を取得しているので、社内の情報セキュリティ審査が通りやすかったです。コンプライアンス要件の厳しい業界でも安心して使えます。", segment: "大企業", tenure: "1〜2年", plan: "エンタープライズ" },
  { respondentId: "R052", score: 5, freeText: "トライアル期間に比べて本番環境のサポートが手薄になった印象があります。契約後のフォローを充実させてほしいです。", segment: "中小企業", tenure: "3〜6ヶ月", plan: "ビジネス" },
  { respondentId: "R053", score: 9, freeText: "データソースとの連携が豊富で、主要なCRM・MAとの自動同期ができます。手動でのデータ取り込みが不要になり大変助かっています。", segment: "大企業", tenure: "1〜2年", plan: "エンタープライズ" },
  { respondentId: "R054", score: 6, freeText: "ヘルプページの情報が古く、現在のUIと一致していないことがあります。スクリーンショットが古いバージョンのものなので、初心者が迷います。", segment: "スタートアップ", tenure: "3〜6ヶ月", plan: "スタータ" },
  { respondentId: "R055", score: 8, freeText: "データのバージョン管理機能があり、過去の状態に戻せるのが安心です。誤操作してもロールバックできるので、安心して新しい分析を試せます。", segment: "中小企業", tenure: "2年以上", plan: "ビジネス" },
  { respondentId: "R056", score: 3, freeText: "同じ機能なのに他社より高い料金設定に不満があります。価格改定を強く要望します。このままでは乗り換えを検討せざるを得ません。", segment: "スタートアップ", tenure: "6ヶ月〜1年", plan: "ビジネス" },
  { respondentId: "R057", score: 9, freeText: "ユーザーコミュニティが活発で、使い方のヒントや事例を参考にできます。同業種のユーザーからのフィードバックは非常に参考になります。", segment: "中小企業", tenure: "1〜2年", plan: "ビジネス" },
  { respondentId: "R058", score: 7, freeText: "全体的には良いサービスですが、カスタマーサクセスの担当者が頻繁に変わるので関係性を築くのが大変です。担当者の継続性を確保してほしいです。", segment: "大企業", tenure: "2年以上", plan: "エンタープライズ" },
  { respondentId: "R059", score: 10, freeText: "スタートアップでも使いやすい価格帯でここまで機能が充実しているサービスはほかにありません。成長に合わせてプランをアップグレードしながら使い続けられます。", segment: "スタートアップ", tenure: "6ヶ月〜1年", plan: "スタータ" },
  { respondentId: "R060", score: 5, freeText: "データの可視化は良いですが、元データの編集機能が弱いです。取り込んだデータに間違いがあっても修正しにくく、再取り込みが必要になります。", segment: "中小企業", tenure: "3〜6ヶ月", plan: "ビジネス" },
];

function splitToSentences(text: string): string[] {
  // 句点・感嘆符・疑問符で分割（空白も区切りとして考慮）
  const parts = text
    .split(/(?<=[。！？])\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length > 0 ? parts : [text.trim()];
}

async function main() {
  console.log("🌱 デモデータの投入を開始します...\n");

  // 1. デモユーザー確認・作成
  let user = await prisma.user.findUnique({ where: { id: DEMO_USER_ID } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        id: DEMO_USER_ID,
        email: "demo@voc-analysis.local",
        name: "デモユーザー",
        role: "admin",
      },
    });
    console.log("✅ デモユーザー作成完了");
  } else {
    console.log("✅ デモユーザー確認済み");
  }

  // 2. デモプロジェクト作成（既存なら skip）
  const existingProject = await prisma.project.findFirst({
    where: { ownerId: DEMO_USER_ID, name: "SaaS顧客満足度調査 2024" },
  });

  if (existingProject) {
    console.log(
      `⚠️  デモプロジェクト「${existingProject.name}」は既に存在します。スキップします。`
    );
    console.log("\n✨ 完了（既存データを維持しました）");
    await prisma.$disconnect();
    return;
  }

  const project = await prisma.project.create({
    data: {
      ownerId: DEMO_USER_ID,
      name: "SaaS顧客満足度調査 2024",
      description:
        "主要顧客60名を対象としたNPS調査。製品の改善優先度の特定と解約防止施策の立案を目的とする。",
      tagsJson: JSON.stringify(["NPS", "2024Q4", "解約分析", "CX改善"]),
      industry: "SaaS / B2B",
      serviceDesc:
        "中小〜大企業向けのデータ分析・可視化SaaSプラットフォーム。CRM・MA連携、ダッシュボード作成、自動レポート生成などの機能を提供。月額サブスクリプション制。",
      hypothesis:
        "サポート品質とUI/UXに問題があり、スタートアップ・中小企業セグメントで解約リスクが高い可能性がある。",
    },
  });
  console.log(`✅ プロジェクト「${project.name}」作成完了`);

  // 3. データセット作成
  const dataset = await prisma.dataset.create({
    data: {
      projectId: project.id,
      fileName: `demo_nps_survey_2024.csv`,
      originalFileName: "NPS調査結果_2024Q4.csv",
      rowCount: DEMO_RESPONSES.length,
      columnMappingJson: JSON.stringify({
        respondentId: "回答者ID",
        score: "推薦スコア",
        freeText: "自由記述",
        segment: "企業規模",
        tenure: "利用期間",
        plan: "契約プラン",
      }),
    },
  });
  console.log(`✅ データセット作成完了（${DEMO_RESPONSES.length}件）`);

  // 4. 回答・文データ作成
  let totalSentences = 0;

  for (const r of DEMO_RESPONSES) {
    const response = await prisma.response.create({
      data: {
        datasetId: dataset.id,
        respondentId: r.respondentId,
        score: r.score,
        freeText: r.freeText,
        attributesJson: JSON.stringify({
          segment: r.segment,
          tenure: r.tenure,
          plan: r.plan,
        }),
      },
    });

    const sentences = splitToSentences(r.freeText);
    for (let i = 0; i < sentences.length; i++) {
      await prisma.sentence.create({
        data: {
          responseId: response.id,
          text: sentences[i],
          order: i,
          // スコアに基づく簡易センチメント設定
          sentiment:
            r.score >= 9
              ? "positive"
              : r.score >= 7
              ? "neutral"
              : r.score <= 5
              ? "negative"
              : "neutral",
          sentimentScore:
            r.score >= 9
              ? 0.6 + (r.score - 9) * 0.2
              : r.score >= 7
              ? (r.score - 7) * 0.15
              : -(0.4 + (6 - r.score) * 0.15),
        },
      });
      totalSentences++;
    }
  }
  console.log(
    `✅ 回答データ作成完了（文データ ${totalSentences}件）`
  );

  // 5. ジャーニーマップ作成
  const journeyMap = await prisma.journeyMap.create({
    data: {
      projectId: project.id,
      name: "SaaS継続利用ジャーニー",
    },
  });

  const phases = [
    { name: "認知・検討", emoji: "👀", order: 0 },
    { name: "導入・オンボーディング", emoji: "🚀", order: 1 },
    { name: "定着・日常利用", emoji: "✅", order: 2 },
    { name: "拡張・高度活用", emoji: "📈", order: 3 },
    { name: "更新・継続判断", emoji: "🔄", order: 4 },
  ];

  for (const phase of phases) {
    await prisma.journeyPhase.create({
      data: {
        journeyMapId: journeyMap.id,
        ...phase,
      },
    });
  }
  console.log(`✅ ジャーニーマップ作成完了（${phases.length}フェーズ）`);

  // 6. 統計サマリー表示
  const promoters = DEMO_RESPONSES.filter((r) => r.score >= 9).length;
  const passives = DEMO_RESPONSES.filter(
    (r) => r.score >= 7 && r.score <= 8
  ).length;
  const detractors = DEMO_RESPONSES.filter((r) => r.score <= 6).length;
  const nps = Math.round(
    ((promoters - detractors) / DEMO_RESPONSES.length) * 100
  );

  console.log("\n📊 デモデータ統計:");
  console.log(`  総回答数: ${DEMO_RESPONSES.length}件`);
  console.log(
    `  プロモーター (9-10): ${promoters}件 (${Math.round((promoters / DEMO_RESPONSES.length) * 100)}%)`
  );
  console.log(
    `  パッシブ (7-8): ${passives}件 (${Math.round((passives / DEMO_RESPONSES.length) * 100)}%)`
  );
  console.log(
    `  ディトラクター (0-6): ${detractors}件 (${Math.round((detractors / DEMO_RESPONSES.length) * 100)}%)`
  );
  console.log(`  NPS スコア: ${nps}`);
  console.log(`  総文数: ${totalSentences}件\n`);

  console.log("✨ デモデータの投入が完了しました！");
  console.log(
    `\n▶ ブラウザで http://localhost:3000 にアクセスし、`
  );
  console.log(
    `   プロジェクト「SaaS顧客満足度調査 2024」を確認してください。`
  );

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("❌ エラーが発生しました:", e);
  prisma.$disconnect();
  process.exit(1);
});
