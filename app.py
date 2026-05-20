import os
import json
import pandas as pd
from flask import Flask, render_template, request, jsonify, Response, stream_with_context
from io import StringIO
import anthropic
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10MB

ANALYSIS_PROMPT = """あなたは一流の経営コンサルタントです。以下の顧客・社内の声データ（問合せログ・アンケート・口コミ等）を深く分析してください。

## 分析対象データ
{data}

## 分析指示
以下のコンサルティングフレームワークを用いて、包括的な分析レポートをJSON形式で出力してください。
データに含まれる実際の声・文言を参照しながら、具体的かつ実践的な分析を行ってください。

### 出力JSON形式（厳守）
```json
{{
  "executive_summary": {{
    "key_findings": ["発見事項1（具体的に）", "発見事項2", "発見事項3"],
    "urgent_issues": ["緊急対応事項1", "緊急対応事項2"],
    "overall_health_score": 数値(1-10),
    "overall_sentiment": "positive/neutral/negative のいずれか",
    "one_line_summary": "データ全体を一言で表すサマリー"
  }},
  "data_overview": {{
    "total_count": データ件数の数値,
    "main_themes": ["主要テーマ1", "主要テーマ2", "主要テーマ3"],
    "sentiment_breakdown": {{"positive": ポジティブ割合(0-100の整数), "neutral": ニュートラル割合(0-100の整数), "negative": ネガティブ割合(0-100の整数)}},
    "top_categories": [
      {{"name": "カテゴリ名", "count": 件数の数値, "percentage": 割合(0-100の整数)}}
    ]
  }},
  "issue_clusters": [
    {{
      "cluster_name": "クラスター名（短く端的に）",
      "description": "このクラスターの説明（2-3文）",
      "issue_count": 推定件数の数値,
      "representative_voices": ["実際のデータから抜粋した代表的な声1", "代表的な声2"],
      "impact_score": 影響度(1-5の整数),
      "frequency_score": 頻度(1-5の整数)
    }}
  ],
  "priority_matrix": [
    {{
      "issue": "課題名",
      "importance": 重要度(1-5の整数),
      "urgency": 緊急度(1-5の整数),
      "priority_label": "最優先/優先/通常/低優先 のいずれか",
      "affected_count": 推定影響件数の数値
    }}
  ],
  "root_cause_analysis": [
    {{
      "issue": "課題名",
      "why_1": "なぜ1：表面的な原因",
      "why_2": "なぜ2：一層深い原因",
      "why_3": "なぜ3：さらに深い原因",
      "root_cause": "根本原因（具体的に）",
      "category": "プロセス/人材/システム/組織/外部環境 のいずれか"
    }}
  ],
  "action_recommendations": [
    {{
      "action": "施策名（動詞から始める）",
      "description": "施策の詳細説明（具体的な手順を含む）",
      "expected_effect": "期待される効果（定量的に示せる場合は数値で）",
      "impact": "高/中/低 のいずれか",
      "effort": "高/中/低 のいずれか",
      "timeline": "即時(1週間以内)/短期(1ヶ月)/中期(3ヶ月)/長期(6ヶ月以上) のいずれか",
      "owner": "推奨担当部門",
      "kpi": "成功指標（具体的な測定方法）"
    }}
  ],
  "roadmap": {{
    "immediate": ["即時アクション1", "即時アクション2"],
    "short_term": ["短期施策1（1ヶ月以内）", "短期施策2"],
    "medium_term": ["中期施策1（3ヶ月以内）", "中期施策2"],
    "long_term": ["長期施策1（6ヶ月以上）", "長期施策2"]
  }}
}}
```

**重要な制約:**
- 必ず上記のJSON形式のみで出力してください（```json と ``` の間にJSONを記述）
- すべてのフィールドを埋めてください
- 数値フィールドには必ず数値を入れてください（文字列不可）
- 日本語で出力してください
- データに基づいた具体的・実践的な内容にしてください"""


def dataframe_to_text(df: pd.DataFrame, max_rows: int = 150) -> str:
    """データフレームをテキストに変換（API送信用）"""
    total = len(df)
    if total > max_rows:
        sample = df.sample(n=max_rows, random_state=42)
        note = f"※ データが{total}件あるため、{max_rows}件をランダムサンプリングして分析します。"
    else:
        sample = df
        note = ""

    lines = [
        f"総データ件数: {total}件",
        f"カラム: {', '.join(df.columns.tolist())}",
        note,
        "",
        sample.to_string(index=False, max_colwidth=300),
    ]
    return "\n".join(line for line in lines if line is not None)


def parse_uploaded_file(file) -> pd.DataFrame:
    """アップロードファイルをDataFrameに変換"""
    filename = file.filename.lower()
    if filename.endswith(".csv"):
        content = file.read()
        for enc in ["utf-8-sig", "utf-8", "shift_jis", "cp932"]:
            try:
                return pd.read_csv(StringIO(content.decode(enc)))
            except (UnicodeDecodeError, Exception):
                continue
        raise ValueError("CSVのエンコーディングを認識できませんでした")
    elif filename.endswith((".xlsx", ".xls")):
        return pd.read_excel(file)
    else:
        raise ValueError("CSV または Excel (.xlsx/.xls) ファイルをアップロードしてください")


def extract_json_from_response(text: str) -> dict:
    """レスポンスからJSONを抽出してパース"""
    # ```json ... ``` ブロックを探す
    if "```json" in text:
        start = text.find("```json") + 7
        end = text.find("```", start)
        if end > start:
            return json.loads(text[start:end].strip())
    # 純粋なJSONを探す
    start = text.find("{")
    end = text.rfind("}") + 1
    if start != -1 and end > start:
        return json.loads(text[start:end])
    raise ValueError("JSONを抽出できませんでした")


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/analyze", methods=["POST"])
def analyze():
    api_key = request.form.get("api_key", "").strip() or os.environ.get("ANTHROPIC_API_KEY", "")
    if not api_key:
        return jsonify({"error": "Anthropic APIキーを入力してください"}), 400

    file = request.files.get("file")
    if not file or file.filename == "":
        return jsonify({"error": "ファイルを選択してください"}), 400

    try:
        df = parse_uploaded_file(file)
    except Exception as e:
        return jsonify({"error": f"ファイル読み込みエラー: {e}"}), 400

    if df.empty:
        return jsonify({"error": "データが空です"}), 400

    # 空白列・全NaN列を除去
    df = df.dropna(axis=1, how="all")
    df = df.loc[:, ~df.columns.str.contains("^Unnamed")]

    data_text = dataframe_to_text(df)

    def generate():
        try:
            client = anthropic.Anthropic(api_key=api_key)
            full_response = ""

            with client.messages.stream(
                model="claude-sonnet-4-6",
                max_tokens=8000,
                messages=[{"role": "user", "content": ANALYSIS_PROMPT.format(data=data_text)}],
            ) as stream:
                for text in stream.text_stream:
                    full_response += text
                    yield f"data: {json.dumps({'type': 'chunk', 'text': text}, ensure_ascii=False)}\n\n"

            # JSONをパース
            report = extract_json_from_response(full_response)
            yield f"data: {json.dumps({'type': 'complete', 'report': report, 'rows': len(df), 'columns': list(df.columns)}, ensure_ascii=False)}\n\n"

        except anthropic.AuthenticationError:
            yield f"data: {json.dumps({'type': 'error', 'message': 'APIキーが無効です。正しいAnthropic APIキーを入力してください'})}\n\n"
        except json.JSONDecodeError as e:
            yield f"data: {json.dumps({'type': 'error', 'message': f'AI応答のJSON解析に失敗しました: {e}'})}\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"

    return Response(stream_with_context(generate()), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


if __name__ == "__main__":
    app.run(debug=True, port=5000)
