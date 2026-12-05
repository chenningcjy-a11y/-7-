import React, { useState } from "react";
import { BookmarkX, CheckCircle2, Eye, Trash2 } from "lucide-react";
import type { SavedMistake } from "../types";
import { MathText } from "./MathText";
import { QuestionFigure } from "./QuestionFigure";

interface MistakeNotebookProps {
  mistakes: SavedMistake[];
  onRemoveMistake: (questionId: string) => void;
  onClearAll: () => void;
  onBackToStudy: () => void;
}

export const MistakeNotebook: React.FC<MistakeNotebookProps> = ({
  mistakes,
  onRemoveMistake,
  onClearAll,
  onBackToStudy,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<string>("全部学科");
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [practiceInputs, setPracticeInputs] = useState<Record<string, string>>({});

  const subjects = ["全部学科", ...Array.from(new Set(mistakes.map((m) => m.subject)))];
  const filtered = mistakes.filter((m) => subjectFilter === "全部学科" || m.subject === subjectFilter);

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 tracking-tight">我的错题本与重练集</h2>
          <p className="mt-1 text-sm text-slate-600">
            共收录 <span className="tabular-nums font-semibold text-slate-900">{mistakes.length}</span> 道重点错题，支持遮盖答案重做与解析复盘。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToStudy}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            返回搜卷做题
          </button>
          {mistakes.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              清空错题本
            </button>
          )}
        </div>
      </div>

      {mistakes.length === 0 ? (
        <div className="py-16 text-center">
          <BookmarkX className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="mt-3 text-sm font-medium text-slate-700">错题本暂时为空</p>
          <p className="mt-1 text-xs text-slate-500">
            在在线做题过程中，点击题目右上角的“收藏错题”，即可保存在这里反复重练。
          </p>
        </div>
      ) : (
        <>
          <div className="py-4 flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
            {subjects.map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => setSubjectFilter(sub)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subjectFilter === sub ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {sub}
              </button>
            ))}
          </div>

          <div className="divide-y divide-slate-200">
            {filtered.map((item, idx) => {
              const q = item.question;
              const isRevealed = Boolean(revealedIds[item.id]);
              return (
                <article key={item.id} className="py-6 first:pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono-tabular font-bold text-slate-900">
                        {String(idx + 1).padStart(2, "0")}.
                      </span>
                      <span className="font-medium text-slate-800">{item.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span>考点：{q.knowledgePoint}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[260px]">来自：{item.paperTitle}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveMistake(q.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      已掌握并移出
                    </button>
                  </div>

                  <div className="mt-3 text-[15px] text-slate-900 leading-relaxed">
                    <MathText text={q.stem} />
                  </div>

                  <QuestionFigure
                    questionNumber={q.number}
                    hasFigure={q.hasFigure}
                    imageUrl={q.imageUrl}
                    imageAlt={q.imageAlt}
                    figureSpec={q.figureSpec}
                  />

                  {q.options && q.options.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                      {q.options.map((opt) => (
                        <div key={opt.label} className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex gap-2">
                          <span className="font-mono-tabular font-semibold text-slate-700">{opt.label}.</span>
                          <span>
                            <MathText text={opt.text} />
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-3">
                    <input
                      type="text"
                      value={practiceInputs[item.id] || ""}
                      onChange={(e) => setPracticeInputs((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      placeholder="重练作答区：输入你的新答案再核对..."
                      className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                    />
                    <button
                      type="button"
                      onClick={() => toggleReveal(item.id)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {isRevealed ? "隐藏原解析" : "查看答案与解析"}
                    </button>
                  </div>

                  {isRevealed && (
                    <div className="mt-3 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-2">
                      {item.userAnswer && (
                        <div className="text-slate-600">
                          <span className="font-semibold">当时作答：</span>
                          {item.userAnswer}
                        </div>
                      )}
                      <div className="text-slate-900">
                        <span className="font-semibold">标准答案：</span>
                        <MathText text={q.answer} />
                      </div>
                      <div className="text-slate-700 leading-relaxed">
                        <span className="font-semibold text-slate-900">详细解析：</span>
                        <MathText text={q.explanation} />
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
};
