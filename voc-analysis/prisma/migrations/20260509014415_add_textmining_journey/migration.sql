-- AlterTable
ALTER TABLE "Sentence" ADD COLUMN "sentiment" TEXT;
ALTER TABLE "Sentence" ADD COLUMN "sentimentScore" REAL;

-- CreateTable
CREATE TABLE "Token" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sentenceId" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "lemma" TEXT NOT NULL,
    "pos" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    CONSTRAINT "Token_sentenceId_fkey" FOREIGN KEY ("sentenceId") REFERENCES "Sentence" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Cooccurrence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "datasetId" TEXT NOT NULL,
    "wordA" TEXT NOT NULL,
    "wordB" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "jaccard" REAL NOT NULL,
    CONSTRAINT "Cooccurrence_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "description" TEXT,
    "keywordsJson" TEXT NOT NULL DEFAULT '[]',
    CONSTRAINT "Category_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Category" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CategoryAssignment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sentenceId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "confidence" REAL NOT NULL DEFAULT 1.0,
    CONSTRAINT "CategoryAssignment_sentenceId_fkey" FOREIGN KEY ("sentenceId") REFERENCES "Sentence" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CategoryAssignment_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "JourneyMap" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JourneyMap_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "JourneyPhase" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "journeyMapId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "description" TEXT,
    "emoji" TEXT,
    CONSTRAINT "JourneyPhase_journeyMapId_fkey" FOREIGN KEY ("journeyMapId") REFERENCES "JourneyMap" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "JourneyMapping" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "journeyPhaseId" TEXT NOT NULL,
    "sentenceId" TEXT NOT NULL,
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "confidence" REAL NOT NULL DEFAULT 1.0,
    CONSTRAINT "JourneyMapping_journeyPhaseId_fkey" FOREIGN KEY ("journeyPhaseId") REFERENCES "JourneyPhase" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "JourneyMapping_sentenceId_fkey" FOREIGN KEY ("sentenceId") REFERENCES "Sentence" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Persona" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "attributesJson" TEXT NOT NULL DEFAULT '{}',
    "description" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Persona_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Token_sentenceId_idx" ON "Token"("sentenceId");

-- CreateIndex
CREATE INDEX "Token_lemma_idx" ON "Token"("lemma");

-- CreateIndex
CREATE INDEX "Cooccurrence_datasetId_idx" ON "Cooccurrence"("datasetId");

-- CreateIndex
CREATE UNIQUE INDEX "Cooccurrence_datasetId_wordA_wordB_key" ON "Cooccurrence"("datasetId", "wordA", "wordB");

-- CreateIndex
CREATE UNIQUE INDEX "CategoryAssignment_sentenceId_categoryId_key" ON "CategoryAssignment"("sentenceId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "JourneyMapping_journeyPhaseId_sentenceId_key" ON "JourneyMapping"("journeyPhaseId", "sentenceId");
