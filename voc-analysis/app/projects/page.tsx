"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

interface Project {
  id: string;
  name: string;
  description?: string;
  tags: string[];
  updatedAt: string;
  owner: { name: string };
  _count: { datasets: number; analysisRuns: number };
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", tags: "", industry: "", serviceDesc: "" });

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) setProjects(data);
        else window.location.href = "/";
      })
      .finally(() => setLoading(false));
  }, []);

  async function createProject() {
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name,
        description: form.description,
        tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
        industry: form.industry,
        serviceDesc: form.serviceDesc,
      }),
    });
    if (res.ok) {
      const p = await res.json();
      setProjects((prev) => [p, ...prev]);
      setOpen(false);
      setForm({ name: "", description: "", tags: "", industry: "", serviceDesc: "" });
      toast.success("プロジェクトを作成しました");
    } else {
      toast.error("作成に失敗しました");
    }
  }

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">プロジェクト一覧</h1>
          <p className="text-sm text-gray-500 mt-1">VoC・インタビューデータを分析するプロジェクトを管理します</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger>
            <span className="inline-flex items-center justify-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition-colors cursor-pointer">
              + 新規プロジェクト
            </span>
          </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>新規プロジェクト作成</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 mt-4">
              <div>
                <Label>プロジェクト名 *</Label>
                <Input
                  placeholder="例: 2024年春 顧客満足度調査"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div>
                <Label>説明</Label>
                <Textarea
                  placeholder="分析の目的・背景"
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  rows={2}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>業界</Label>
                  <Input
                    placeholder="例: SaaS / 小売"
                    value={form.industry}
                    onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>タグ（カンマ区切り）</Label>
                  <Input
                    placeholder="例: NPS, 2024Q1"
                    value={form.tags}
                    onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))}
                  />
                </div>
              </div>
              <div>
                <Label>サービス概要</Label>
                <Textarea
                  placeholder="分析対象のサービスについて（AIが文脈を理解するために使用）"
                  value={form.serviceDesc}
                  onChange={(e) => setForm((f) => ({ ...f, serviceDesc: e.target.value }))}
                  rows={2}
                />
              </div>
              <Button
                onClick={createProject}
                disabled={!form.name.trim()}
                className="w-full bg-indigo-600 hover:bg-indigo-700"
              >
                作成
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-white rounded-xl border border-gray-200 p-6 animate-pulse">
              <div className="h-4 bg-gray-200 rounded w-3/4 mb-3" />
              <div className="h-3 bg-gray-100 rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="text-center py-24 text-gray-400">
          <div className="text-5xl mb-4">📁</div>
          <p className="text-lg font-medium">プロジェクトがありません</p>
          <p className="text-sm mt-1">右上の「新規プロジェクト」から作成してください</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => (
            <Link key={p.id} href={`/projects/${p.id}`}>
              <div className="bg-white rounded-xl border border-gray-200 p-6 hover:border-indigo-300 hover:shadow-md transition-all cursor-pointer">
                <div className="flex items-start justify-between mb-3">
                  <h3 className="font-semibold text-gray-900 text-sm leading-snug">{p.name}</h3>
                </div>
                {p.description && (
                  <p className="text-xs text-gray-500 mb-3 line-clamp-2">{p.description}</p>
                )}
                <div className="flex flex-wrap gap-1 mb-4">
                  {p.tags.map((t) => (
                    <Badge key={t} variant="secondary" className="text-xs">
                      {t}
                    </Badge>
                  ))}
                </div>
                <div className="flex items-center justify-between text-xs text-gray-400">
                  <span>
                    データ {p._count?.datasets ?? 0}件 / 分析 {p._count?.analysisRuns ?? 0}件
                  </span>
                  <span>{new Date(p.updatedAt).toLocaleDateString("ja-JP")}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
