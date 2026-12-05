import React, { useState } from "react";
import { BookOpen, FileText, Loader2, Search } from "lucide-react";
import type { HomeworkSite, SearchMode } from "../types";

interface SearchStudioProps {
  mode: SearchMode;
  onModeChange: (mode: SearchMode) => void;
  query: string;
  onQueryChange: (q: string) => void;
  questionCount: number | "all";
  onQuestionCountChange: (count: number | "all") => void;
  selectedSites: HomeworkSite[];
  onSubmitSearch: (overrideQuery?: string, overrideMode?: SearchMode) => void;
  isSearching: boolean;
  progressStage: string | null;
  errorMessage: string | null;
}

const PAPER_EXAMPLES = [
  "高一数学必修一期末试卷",
  "人教版八年级上册物理期末考试卷",
  "九年级数学上册二次函数单元测试卷",
  "高二英语上学期期末真题试卷",
];

const KNOWLEDGE_EXAMPLES = [
  "数学三角函数知识点及典型题",
  "高中数学函数单调性与奇偶性",
  "初中物理浮力与阿基米德原理",
  "高中英语定语从句专项练习",
];

const PRESET_COUNTS = [10, 15, 20, 30];

export const SearchStudio: React.FC<SearchStudioProps> = ({
  mode,
  onModeChange,
  query,
  onQueryChange,
  questionCount,
  onQuestionCountChange,
  selectedSites,
  onSubmitSearch,
  isSearching,
  progressStage,
  errorMessage,
}) => {
  const examples = mode === "paper" ? PAPER_EXAMPLES : KNOWLEDGE_EXAMPLES;
  const [customDraft, setCustomDraft] = useState<string>(
    typeof questionCount === "number" ? String(questionCount) : "18"
  );
  const [isCustomInput, setIsCustomInput] = useState<boolean>(
    typeof questionCount === "number" && !PRESET_COUNTS.includes(questionCount)
  );

  const selectValue =
    questionCount === "all"
      ? "all"
      : isCustomInput || !PRESET_COUNTS.includes(questionCount)
        ? "custom"
        : String(questionCount);

  const handleSelectChange = (val: string) => {
    if (val === "all") {
      setIsCustomInput(false);
      onQuestionCountChange("all");
    } else if (val === "custom") {
      setIsCustomInput(true);
      const parsed = Math.min(Math.max(Number(customDraft) || 18, 1), 50);
      setCustomDraft(String(parsed));
      onQuestionCountChange(parsed);
    } else {
      setIsCustomInput(false);
      const num = Number(val);
      setCustomDraft(String(num));
      onQuestionCountChange(num);
    }
  };

  const handleCustomInputChange = (raw: string) => {
    setCustomDraft(raw);
    const num = parseInt(raw, 10);
    if (!Number.isNaN(num) && num >= 1) {
      onQuestionCountChange(Math.min(num, 50));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSearching) return;
    onSubmitSearch();
  };

  return (
    <section id="search-section" className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 tracking-tight">
            02. 输入试卷或知识点需求，自动搜寻并下载做题
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            系统将在您勾选的{" "}
            <span className="tabular-nums font-semibold text-slate-900">{selectedSites.length}</span>{" "}
            个网站中定向检索，默认完整截取原卷或专题的全部题目，也可自定义载入题量。
          </p>
        </div>

        {/* Mode Segmented Toggle */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start md:self-auto shrink-0">
          <button
            type="button"
            onClick={() => onModeChange("paper")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === "paper" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            整套试卷下载做题
          </button>
          <button
            type="button"
            onClick={() => onModeChange("knowledge")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === "knowledge" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            知识点专项刷题
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-5">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={
                mode === "paper"
                  ? "输入想找的整套试卷，例如：高一数学必修一期末试卷（人教A版）"
                  : "输入想刷的知识点，例如：数学三角函数、二次函数最值、牛顿第二定律"
              }
              className="w-full pl-10 pr-4 py-3 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600 transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2 px-3 py-2.5 bg-slate-50 border border-slate-300 rounded-lg">
              <label htmlFor="q-count-select" className="text-xs text-slate-600 whitespace-nowrap">
                载入题量
              </label>
              <select
                id="q-count-select"
                value={selectValue}
                onChange={(e) => handleSelectChange(e.target.value)}
                className="text-xs font-medium text-slate-900 bg-transparent focus:outline-none tabular-nums cursor-pointer"
              >
                <option value="all">全部完整截取</option>
                {PRESET_COUNTS.map((cnt) => (
                  <option key={cnt} value={String(cnt)}>
                    {cnt} 题
                  </option>
                ))}
                <option value="custom">自定义题数...</option>
              </select>

              {selectValue === "custom" && (
                <div className="flex items-center gap-1 pl-2 border-l border-slate-300">
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={customDraft}
                    onChange={(e) => handleCustomInputChange(e.target.value)}
                    aria-label="自定义载入题目数量"
                    className="w-14 px-1.5 py-0.5 text-xs font-mono-tabular text-center bg-white border border-slate-300 rounded focus:outline-none focus:border-sky-600"
                  />
                  <span className="text-xs text-slate-600">题</span>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isSearching}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSearching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  正在搜卷载入...
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" />
                  自动搜索并载入做题
                </>
              )}
            </button>
          </div>
        </div>

        {/* Selected Websites Summary + Quick Examples (fill-on-click so users can customize count before searching) */}
        <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="text-slate-600 truncate">
            <span className="font-medium text-slate-800">当前检索范围：</span>
            {selectedSites.length > 0 ? (
              <span>
                {selectedSites
                  .slice(0, 5)
                  .map((s) => s.name)
                  .join("、")}
                {selectedSites.length > 5 ? ` 等共 ${selectedSites.length} 个网站` : ""}
              </span>
            ) : (
              <span className="text-red-600 font-medium">未选择任何网站，请先在上方勾选至少 1 个网站</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-slate-500 shrink-0">点击填入示例：</span>
            {examples.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => onQueryChange(ex)}
                disabled={isSearching}
                className="text-sky-700 hover:text-sky-900 hover:underline transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      </form>

      {/* Progress / Error Feedback */}
      {progressStage && (
        <div className="mt-4 flex items-center gap-2.5 px-4 py-3 bg-sky-50 border border-sky-200 rounded-lg text-sm text-sky-900">
          <Loader2 className="w-4 h-4 animate-spin text-sky-600 shrink-0" />
          <span>{progressStage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          <span>{errorMessage}</span>
          {!isSearching && query.trim() && (
            <button
              type="button"
              onClick={() => onSubmitSearch()}
              className="px-3 py-1 text-xs font-medium text-red-800 bg-white border border-red-300 hover:bg-red-100 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              重新搜索
            </button>
          )}
        </div>
      )}
    </section>
  );
};
