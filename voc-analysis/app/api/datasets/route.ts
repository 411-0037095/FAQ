import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import {
  isNoiseResponse,
  maskPII,
  splitIntoSentences,
  applyDictionary,
} from "@/lib/preprocessing";

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const formData = await req.formData();
    const projectId = formData.get("projectId") as string;
    const file = formData.get("file") as File;
    const columnMappingRaw = formData.get("columnMapping") as string;
    const enablePIIMasking = formData.get("enablePIIMasking") === "true";
    const enableNoiseFilter = formData.get("enableNoiseFilter") === "true";
    const dictionaryRaw = formData.get("dictionary") as string;

    if (!projectId || !file) {
      return NextResponse.json({ error: "projectIdとfileは必須です" }, { status: 400 });
    }

    const columnMapping = columnMappingRaw ? JSON.parse(columnMappingRaw) : null;
    const dictionary: Record<string, string> = dictionaryRaw ? JSON.parse(dictionaryRaw) : {};

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let rows: Record<string, string>[] = [];

    if (file.name.endsWith(".csv")) {
      const { default: Papa } = await import("papaparse");
      const text = new TextDecoder("utf-8").decode(buffer);
      const result = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
      rows = result.data;
    } else if (file.name.endsWith(".xlsx") || file.name.endsWith(".xls")) {
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(buffer, { type: "buffer" });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      rows = XLSX.utils.sheet_to_json<Record<string, string>>(sheet, { defval: "" });
    } else {
      return NextResponse.json({ error: "CSV または Excel ファイルのみ対応しています" }, { status: 400 });
    }

    const dataset = await prisma.dataset.create({
      data: {
        projectId,
        fileName: `${Date.now()}_${file.name}`,
        originalFileName: file.name,
        columnMappingJson: columnMapping ? JSON.stringify(columnMapping) : null,
        rowCount: rows.length,
      },
    });

    const idCol = columnMapping?.respondentId;
    const textCol = columnMapping?.freeText;
    const scoreCol = columnMapping?.score;
    const attrCols: string[] = columnMapping?.attributes || [];

    let excludedCount = 0;

    for (const row of rows) {
      const rawText = textCol ? (row[textCol] || "") : "";
      let text = applyDictionary(rawText, dictionary);

      if (enablePIIMasking && text) {
        const masked = maskPII(text);
        text = masked.masked;
      }

      const noiseCheck = enableNoiseFilter ? isNoiseResponse(text) : { isNoise: false, reason: "" };

      const attributes: Record<string, string> = {};
      for (const col of attrCols) {
        if (row[col]) attributes[col] = row[col];
      }

      const response = await prisma.response.create({
        data: {
          datasetId: dataset.id,
          respondentId: idCol ? row[idCol] : undefined,
          attributesJson: Object.keys(attributes).length > 0 ? JSON.stringify(attributes) : null,
          freeText: text,
          score: scoreCol && row[scoreCol] ? parseFloat(row[scoreCol]) : undefined,
          isExcluded: noiseCheck.isNoise,
          exclusionReason: noiseCheck.reason || undefined,
        },
      });

      if (noiseCheck.isNoise) {
        excludedCount++;
      } else if (text && text.length > 3) {
        const sentences = splitIntoSentences(text);
        for (let i = 0; i < sentences.length; i++) {
          if (sentences[i].trim().length > 3) {
            await prisma.sentence.create({
              data: { responseId: response.id, text: sentences[i].trim(), order: i },
            });
          }
        }
      }
    }

    const sentenceCount = await prisma.sentence.count({
      where: { response: { datasetId: dataset.id } },
    });

    const profileData = {
      totalRows: rows.length,
      validRows: rows.length - excludedCount,
      excludedRows: excludedCount,
      sentenceCount,
    };

    await prisma.dataset.update({
      where: { id: dataset.id },
      data: {
        profileDataJson: JSON.stringify(profileData),
        rowCount: rows.length,
      },
    });

    await logAudit(user.id, "dataset.upload", {
      projectId,
      target: file.name,
      payload: profileData as Record<string, unknown>,
    });

    return NextResponse.json({ dataset: { ...dataset, profileData }, profileData }, { status: 201 });
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    console.error("[Dataset Upload]", e);
    return NextResponse.json({ error: "アップロードに失敗しました" }, { status: 500 });
  }
}
