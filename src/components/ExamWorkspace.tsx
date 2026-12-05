import React, { useEffect, useState } from "react";
import {
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  Lightbulb,
  Loader2,
  Printer,
  RotateCcw,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  DiscoveredResource,
  ExamPaper,
  ExamQuestion,
  SavedMistake,
  SubjectiveGradeResult,
} from "../types";
import { MathText } from "./MathText";
import { QuestionFigure } from "./QuestionFigure";
import { fetchJsonSafely } from "../utils/fetchJson";

interface ExamWorkspaceProps {
  resources: DiscoveredResource[];
  activeResourceId: string | null;
  paper: ExamPaper | null;
  savedPapers: ExamPaper[];
  mistakes: SavedMistake[];
  isLoadingPaper: boolean;
  isHydratingFigures?: boolean;
  onLoadResource: (resource: DiscoveredResource) => void;
  onSelectSavedPaper: (paper: ExamPaper) => void;
  onToggleMistake: (question: ExamQuestion, paper: ExamPaper, userAnswer?: string) => void;
}

const MATH_SYMBOLS = ["π", "√", "°", "∞", "≤", "≥", "±", "≠", "/", "^", "sin", "cos", "tan"];

function normalizeChoiceAnswer(ans: string): string {
  return ans
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .split("")
    .sort()
    .join("");
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function buildPaperMarkdown(paper: ExamPaper): string {
  const lines: string[] = [];
  lines.push(`# ${paper.title}`);
  lines.push("");
  lines.push(
    `学科：${paper.subject} | 学段：${paper.grade} | 满分：${paper.totalScore} 分 | 建议时长：${paper.suggestedMinutes} 分钟`
  );
  lines.push(`来源网站：${paper.sourceSites.join("、")}`);
  if (paper.sourceUrls.length > 0) {
    lines.push("检索原网页链接：");
    paper.sourceUrls.forEach((u) => {
      lines.push(`- [${u.title}](${u.url})`);
    });
  }
  lines.push("");
  lines.push("---");
  lines.push("");
  paper.questions.forEach((q) => {
    const typeLabel =
      q.type === "single_choice"
        ? "单选题"
        : q.type === "multiple_choice"
          ? "多选题"
          : q.type === "fill_blank"
            ? "填空题"
            : "解答题";
    lines.push(`### 第 ${q.number} 题（${typeLabel} · ${q.score} 分 · 考点：${q.knowledgePoint}）`);
    lines.push("");
    lines.push(q.stem);
    if (q.imageUrl) {
      lines.push("");
      lines.push(`![${q.imageAlt || `第 ${q.number} 题配图`}](${q.imageUrl})`);
    } else if (q.figureSpec?.caption) {
      lines.push("");
      lines.push(`> [题干配图] ${q.figureSpec.caption}`);
    }
    lines.push("");
    if (q.options && q.options.length > 0) {
      q.options.forEach((opt) => {
        lines.push(`- ${opt.label}. ${opt.text}`);
      });
      lines.push("");
    }
  });
  lines.push("---");
  lines.push("");
  lines.push("## 参考答案与详细解析");
  lines.push("");
  paper.questions.forEach((q) => {
    lines.push(`**第 ${q.number} 题答案**：${q.answer}`);
    lines.push(`> 解析：${q.explanation}`);
    lines.push("");
  });
  return lines.join("\n");
}

export const ExamWorkspace: React.FC<ExamWorkspaceProps> = ({
  resources,
  activeResourceId,
  paper,
  savedPapers,
  mistakes,
  isLoadingPaper,
  isHydratingFigures,
  onLoadResource,
  onSelectSavedPaper,
  onToggleMistake,
}) => {
  const [userAnswers, setUserAnswers] = useState<Record<string, string>>({});
  const [checkedQuestions, setCheckedQuestions] = useState<Record<string, boolean>>({});
  const [shownHints, setShownHints] = useState<Record<string, boolean>>({});
  const [subjectiveGrades, setSubjectiveGrades] = useState<Record<string, SubjectiveGradeResult>>({});
  const [gradingQuestionId, setGradingQuestionId] = useState<string | null>(null);
  const [gradingError, setGradingError] = useState<Record<string, string>>({});
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [viewMode, setViewMode] = useState<"all" | "focus">("all");
  const [focusIndex, setFocusIndex] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  // Reset answer state when loading a new paper
  useEffect(() => {
    setUserAnswers({});
    setCheckedQuestions({});
    setShownHints({});
    setSubjectiveGrades({});
    setGradingError({});
    setIsSubmitted(false);
    setFocusIndex(0);
    setElapsedSeconds(0);
  }, [paper?.id]);

  // Study timer
  useEffect(() => {
    if (!paper || isSubmitted) return;
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [paper?.id, isSubmitted]);

  const mistakeIds = new Set(mistakes.map((m) => m.question.id));

  const setSingleAnswer = (qId: string, label: string) => {
    if (isSubmitted) return;
    setUserAnswers((prev) => ({ ...prev, [qId]: label }));
  };

  const toggleMultipleAnswer = (qId: string, label: string) => {
    if (isSubmitted) return;
    setUserAnswers((prev) => {
      const current = (prev[qId] || "").toUpperCase().split("").filter(Boolean);
      const exists = current.includes(label);
      const next = exists ? current.filter((l) => l !== label) : [...current, label];
      return { ...prev, [qId]: next.sort().join("") };
    });
  };

  const setTextAnswer = (qId: string, val: string) => {
    if (isSubmitted) return;
    setUserAnswers((prev) => ({ ...prev, [qId]: val }));
  };

  const appendMathSymbol = (qId: string, sym: string) => {
    if (isSubmitted) return;
    setUserAnswers((prev) => ({ ...prev, [qId]: `${prev[qId] || ""}${sym}` }));
  };

  const isObjectiveCorrect = (q: ExamQuestion, ans: string | undefined): boolean | null => {
    if (!ans || !ans.trim()) return null;
    if (q.type === "single_choice" || q.type === "multiple_choice") {
      return normalizeChoiceAnswer(ans) === normalizeChoiceAnswer(q.answer);
    }
    if (q.type === "fill_blank") {
      const cleanUser = ans.trim().replace(/\s+/g, "").toLowerCase();
      const cleanRef = q.answer.trim().replace(/\s+/g, "").replace(/\$/g, "").toLowerCase();
      if (cleanUser === cleanRef) return true;
      return null; // Could be equivalent math form; allow AI grading or self-check
    }
    return null;
  };

  const handleGradeSubjective = async (q: ExamQuestion) => {
    const ans = userAnswers[q.id]?.trim();
    if (!ans) {
      setGradingError((prev) => ({ ...prev, [q.id]: "请先输入您的作答内容。" }));
      return;
    }
    setGradingQuestionId(q.id);
    setGradingError((prev) => ({ ...prev, [q.id]: "" }));
    try {
      const data = await fetchJsonSafely<{ result: SubjectiveGradeResult }>("/api/grade-answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, userAnswer: ans }),
      });
      setSubjectiveGrades((prev) => ({ ...prev, [q.id]: data.result }));
      setCheckedQuestions((prev) => ({ ...prev, [q.id]: true }));
    } catch (err) {
      setGradingError((prev) => ({
        ...prev,
        [q.id]: err instanceof Error ? err.message : "批改失败，请稍后重试",
      }));
    } finally {
      setGradingQuestionId(null);
    }
  };

  const handleSubmitFullPaper = () => {
    if (!paper) return;
    const allChecked: Record<string, boolean> = {};
    paper.questions.forEach((q) => {
      allChecked[q.id] = true;
    });
    setCheckedQuestions(allChecked);
    setIsSubmitted(true);
  };

  const handleResetPaper = () => {
    setUserAnswers({});
    setCheckedQuestions({});
    setShownHints({});
    setSubjectiveGrades({});
    setGradingError({});
    setIsSubmitted(false);
    setElapsedSeconds(0);
  };

  const handleDownloadMarkdown = () => {
    if (!paper) return;
    const md = buildPaperMarkdown(paper);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${paper.title.replace(/[\\/:*?"<>|]/g, "_")}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const scrollToQuestion = (index: number) => {
    if (viewMode === "focus") {
      setFocusIndex(index);
      return;
    }
    const el = document.getElementById(`question-card-${index + 1}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // Calculate score tally when submitted or partially checked
  const answeredCount = paper
    ? paper.questions.filter((q) => Boolean(userAnswers[q.id]?.trim())).length
    : 0;

  let earnedScore = 0;
  let objectiveMaxScore = 0;
  let objectiveCorrectCount = 0;
  let objectiveTotalCount = 0;

  if (paper) {
    for (const q of paper.questions) {
      if (q.type === "single_choice" || q.type === "multiple_choice") {
        objectiveTotalCount++;
        objectiveMaxScore += q.score;
        if (isObjectiveCorrect(q, userAnswers[q.id]) === true) {
          objectiveCorrectCount++;
          earnedScore += q.score;
        }
      } else if (subjectiveGrades[q.id]) {
        earnedScore += subjectiveGrades[q.id].scoreAwarded;
      } else if (q.type === "fill_blank" && isObjectiveCorrect(q, userAnswers[q.id]) === true) {
        earnedScore += q.score;
      }
    }
  }

  const displayedQuestions = paper
    ? viewMode === "focus"
      ? [paper.questions[focusIndex]].filter(Boolean)
      : paper.questions
    : [];

  return (
    <section id="workspace-section" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Rail: Discovered Website Resources + Answer Sheet + History */}
      <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-6 no-print">
        {/* Answer Card & Timer (when paper is active) */}
        {paper && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-900">答题进度与计时</h3>
              <div className="inline-flex items-center gap-1.5 text-xs font-mono-tabular text-slate-700">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>{formatTimer(elapsedSeconds)}</span>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
              <span>
                已作答{" "}
                <strong className="tabular-nums text-slate-900">
                  {answeredCount} / {paper.questions.length}
                </strong>{" "}
                题
              </span>
              {isSubmitted && (
                <span className="font-semibold text-sky-700 tabular-nums">
                  当前核对得分：{earnedScore} / {paper.totalScore} 分
                </span>
              )}
            </div>

            {/* Numbered Question Grid */}
            <div className="mt-3 grid grid-cols-6 gap-2">
              {paper.questions.map((q, idx) => {
                const hasAns = Boolean(userAnswers[q.id]?.trim());
                const isChecked = Boolean(checkedQuestions[q.id]);
                const objState = isObjectiveCorrect(q, userAnswers[q.id]);
                const subGrade = subjectiveGrades[q.id];

                let cellClass = "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-400";
                if (isChecked) {
                  if (objState === true || subGrade?.isCorrect) {
                    cellClass = "border-emerald-500 bg-emerald-50 text-emerald-800 font-semibold";
                  } else if (objState === false || (subGrade && !subGrade.isCorrect)) {
                    cellClass = "border-red-400 bg-red-50 text-red-700 font-semibold";
                  } else if (hasAns) {
                    cellClass = "border-sky-600 bg-sky-50 text-sky-800 font-semibold";
                  }
                } else if (hasAns) {
                  cellClass = "border-sky-600 bg-sky-600 text-white font-semibold";
                }

                const isFocusCurrent = viewMode === "focus" && focusIndex === idx;

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => scrollToQuestion(idx)}
                    className={`h-9 rounded-lg border text-xs font-mono-tabular transition-colors cursor-pointer ${cellClass} ${
                      isFocusCurrent ? "ring-2 ring-sky-600 ring-offset-1" : ""
                    }`}
                  >
                    {q.number}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2">
              {!isSubmitted ? (
                <button
                  type="button"
                  onClick={handleSubmitFullPaper}
                  className="flex-1 py-2.5 px-4 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  交卷并自动批改
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleResetPaper}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  清空答案重做
                </button>
              )}
            </div>
          </div>
        )}

        {/* Discovered Website Resources */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">所选网站检索结果</h3>
            <span className="text-xs text-slate-500 tabular-nums">{resources.length} 份资源</span>
          </div>

          {resources.length === 0 ? (
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              在上方选择网站并输入需求后，这里将列出从对应网站中找到的真实试卷链接与专题页面，点击即可一键下载载入。
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {resources.map((res) => {
                const isActive = res.id === activeResourceId;
                return (
                  <li key={res.id} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-semibold text-sky-700">{res.siteName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{res.resourceType}</span>
                        </div>
                        <p className="mt-1 text-xs font-medium text-slate-900 leading-snug line-clamp-2">
                          {res.title}
                        </p>
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 line-clamp-2">{res.snippet}</p>
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <a
                        href={res.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        查看原网站页面
                      </a>
                      <button
                        type="button"
                        disabled={isLoadingPaper}
                        onClick={() => onLoadResource(res)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                          isActive
                            ? "bg-sky-600 text-white"
                            : "bg-slate-100 text-slate-800 hover:bg-slate-200"
                        }`}
                      >
                        <FileDown className="w-3 h-3" />
                        {isActive ? "已载入" : "下载此卷做题"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Saved Downloaded Papers History */}
        {savedPapers.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-900">已下载试卷记录</h3>
              <span className="text-xs text-slate-500 tabular-nums">{savedPapers.length} 份</span>
            </div>
            <ul className="mt-2 divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {savedPapers.map((sp) => (
                <li key={sp.id} className="py-2.5">
                  <button
                    type="button"
                    onClick={() => onSelectSavedPaper(sp)}
                    className={`w-full text-left group cursor-pointer ${
                      sp.id === paper?.id ? "text-sky-700 font-semibold" : "text-slate-700 hover:text-slate-900"
                    }`}
                  >
                    <div className="text-xs leading-snug line-clamp-1 group-hover:underline">{sp.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 flex items-center gap-1.5">
                      <span>{sp.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{sp.questions.length} 题</span>
                      <span aria-hidden="true">·</span>
                      <span>{sp.sourceSites[0] || "精选来源"}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>

      {/* Right Main Stage: Interactive Exam Paper Sheet */}
      <div className="lg:col-span-8 print-full">
        {isLoadingPaper ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-sky-600 mx-auto" />
            <h3 className="mt-4 text-base font-semibold text-slate-900">
              正在从所选网站自动下载并解析试题...
            </h3>
            <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
              正在读取网页中的题目内容、整理数学公式与选项，并生成标准答案和逐题解析。
            </p>
          </div>
        ) : !paper ? (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="aspect-[16/9] w-full bg-slate-100 relative overflow-hidden">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/study_paper_empty_state_1796483282702.jpg"
                  alt="标准试卷与三角函数单位圆学习工作台"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-sky-50 text-slate-500 p-8">
                  <Sparkles className="w-10 h-10 text-sky-600 mb-3" />
                  <p className="text-sm font-medium text-slate-700">知卷学堂 · 在线搜卷与答题台</p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-900/75 via-slate-900/20 to-transparent flex items-end p-6 sm:p-8">
                <div className="text-white max-w-xl">
                  <h3 className="text-xl sm:text-2xl font-semibold tracking-tight">
                    从知名作业网站一键搜卷，立即开始在线做题
                  </h3>
                  <p className="mt-2 text-sm text-slate-200 leading-relaxed">
                    选择您偏好的题库网站（如学科网、组卷网、菁优网、第一试卷网等），输入“高一数学必修一期末试卷”或“数学三角函数知识点”，即可自动抓取试题并批改解析。
                  </p>
                </div>
              </div>
            </div>

            <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <div className="text-xs font-mono-tabular font-semibold text-sky-700">01 / 多站协同检索</div>
                <p className="mt-1.5 text-sm font-medium text-slate-900">自定义网站范围</p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  支持多选或单选知名中小学题库网站，也可手动添加学校常用资源站。
                </p>
              </div>
              <div>
                <div className="text-xs font-mono-tabular font-semibold text-sky-700">02 / 自动解析排版</div>
                <p className="mt-1.5 text-sm font-medium text-slate-900">完整公式与题型还原</p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  支持选择、填空、解答题型与 LaTeX 数学公式渲染，并支持下载到本地。
                </p>
              </div>
              <div>
                <div className="text-xs font-mono-tabular font-semibold text-sky-700">03 / 智能批改复盘</div>
                <p className="mt-1.5 text-sm font-medium text-slate-900">客观秒判与主观批改</p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  交卷后自动统计得分，解答题支持逐步批改点评，薄弱题可一键存入错题本。
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            {/* Exam Sheet Header */}
            <div className="pb-6 border-b border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-medium text-sky-700">
                      {paper.mode === "paper" ? "整套试卷模式" : "知识点专项模式"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{paper.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span>{paper.grade}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums font-medium text-slate-800">共 {paper.questions.length} 题</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">满分 {paper.totalScore} 分</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">建议 {paper.suggestedMinutes} 分钟</span>
                  </div>
                  <h2 className="mt-2 text-2xl font-bold text-slate-900 tracking-tight leading-snug">
                    {paper.title}
                  </h2>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{paper.summaryNote}</p>
                </div>

                {/* Toolbar Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setViewMode("all")}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        viewMode === "all" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                      }`}
                    >
                      整卷浏览
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("focus")}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        viewMode === "focus" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                      }`}
                    >
                      逐题专注
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadMarkdown}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    下载试卷 (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    打印 / PDF
                  </button>
                </div>
              </div>

              {/* Verified Source Attribution */}
              {paper.sourceUrls.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
                  <span className="font-medium text-slate-700">参考来源网站：</span>
                  {paper.sourceUrls.map((src, idx) => (
                    <a
                      key={idx}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sky-700 hover:text-sky-900 hover:underline max-w-[240px] truncate"
                    >
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ))}
                </div>
              )}

              {/* Overall Submission Result Banner */}
              {isSubmitted && (
                <div className="mt-5 p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      试卷已提交批改 · 用时 {formatTimer(elapsedSeconds)}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      客观题（单选/多选）答对{" "}
                      <span className="tabular-nums font-semibold text-emerald-700">
                        {objectiveCorrectCount} / {objectiveTotalCount}
                      </span>{" "}
                      道；填空与解答题可点击下方“AI 智能批改本题”或对照参考解析自行核对。
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs text-slate-500">已核定得分</div>
                    <div className="text-2xl font-bold text-sky-700 font-mono-tabular">
                      {earnedScore} <span className="text-sm font-normal text-slate-500">/ {paper.totalScore}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Questions List */}
            <div className="divide-y divide-slate-200">
              {displayedQuestions.map((q) => {
                const userAns = userAnswers[q.id] || "";
                const isChecked = Boolean(checkedQuestions[q.id]);
                const objCorrect = isObjectiveCorrect(q, userAns);
                const subGrade = subjectiveGrades[q.id];
                const isMistakeSaved = mistakeIds.has(q.id);
                const typeLabel =
                  q.type === "single_choice"
                    ? "单选题"
                    : q.type === "multiple_choice"
                      ? "多选题"
                      : q.type === "fill_blank"
                        ? "填空题"
                        : "解答题";

                return (
                  <article key={q.id} id={`question-card-${q.number}`} className="py-7 first:pt-6 last:pb-2">
                    {/* Question Meta Line */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono-tabular text-sm font-bold text-slate-900">
                          {String(q.number).padStart(2, "0")}.
                        </span>
                        <span className="font-medium text-slate-800">{typeLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{q.score} 分</span>
                        <span aria-hidden="true">·</span>
                        <span>考点：{q.knowledgePoint}</span>
                        <span aria-hidden="true">·</span>
                        <span>难度：{q.difficulty}</span>
                        {(q.hasFigure || q.imageUrl || q.figureSpec) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-sky-700">含题干配图</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-3 no-print">
                        <button
                          type="button"
                          onClick={() => onToggleMistake(q, paper, userAns)}
                          className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                            isMistakeSaved ? "text-amber-700" : "text-slate-500 hover:text-slate-900"
                          }`}
                        >
                          <Bookmark className={`w-3.5 h-3.5 ${isMistakeSaved ? "fill-amber-500 text-amber-600" : ""}`} />
                          {isMistakeSaved ? "已存错题本" : "收藏错题"}
                        </button>
                      </div>
                    </div>

                    {/* Question Stem */}
                    <div className="mt-3 text-[15px] leading-relaxed text-slate-900">
                      <MathText text={q.stem} />
                    </div>

                    <QuestionFigure
                      questionNumber={q.number}
                      hasFigure={q.hasFigure}
                      imageUrl={q.imageUrl}
                      imageAlt={q.imageAlt}
                      figureSpec={q.figureSpec}
                      isLoadingFigure={Boolean(isHydratingFigures)}
                    />

                    {/* Interactive Answer Area */}
                    {q.type === "single_choice" && q.options && (
                      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {q.options.map((opt) => {
                          const isSelected = userAns === opt.label;
                          const isCorrectOpt = normalizeChoiceAnswer(q.answer) === opt.label;

                          let optStyle = "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50";
                          if (isChecked) {
                            if (isCorrectOpt) {
                              optStyle = "border-emerald-500 bg-emerald-50/70 text-emerald-950";
                            } else if (isSelected && !isCorrectOpt) {
                              optStyle = "border-red-400 bg-red-50/70 text-red-950";
                            }
                          } else if (isSelected) {
                            optStyle = "border-sky-600 bg-sky-50/60 text-sky-950";
                          }

                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => setSingleAnswer(q.id, opt.label)}
                              className={`flex items-start gap-3 p-3.5 rounded-lg border text-left text-sm transition-colors cursor-pointer ${optStyle}`}
                            >
                              <span
                                className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-mono-tabular font-semibold shrink-0 border ${
                                  isSelected
                                    ? "bg-sky-600 border-sky-600 text-white"
                                    : "bg-slate-50 border-slate-300 text-slate-700"
                                }`}
                              >
                                {opt.label}
                              </span>
                              <span className="leading-relaxed pt-0.5">
                                <MathText text={opt.text} />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {q.type === "multiple_choice" && q.options && (
                      <div className="mt-4">
                        <div className="mb-2 text-xs text-slate-500">
                          多选题（可选择多个选项，当前已选：{userAns || "未选"}）
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {q.options.map((opt) => {
                            const selectedLetters = userAns.split("");
                            const isSelected = selectedLetters.includes(opt.label);
                            const correctLetters = normalizeChoiceAnswer(q.answer).split("");
                            const isCorrectOpt = correctLetters.includes(opt.label);

                            let optStyle = "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50";
                            if (isChecked) {
                              if (isCorrectOpt) {
                                optStyle = "border-emerald-500 bg-emerald-50/70 text-emerald-950";
                              } else if (isSelected && !isCorrectOpt) {
                                optStyle = "border-red-400 bg-red-50/70 text-red-950";
                              }
                            } else if (isSelected) {
                              optStyle = "border-sky-600 bg-sky-50/60 text-sky-950";
                            }

                            return (
                              <button
                                key={opt.label}
                                type="button"
                                onClick={() => toggleMultipleAnswer(q.id, opt.label)}
                                className={`flex items-start gap-3 p-3.5 rounded-lg border text-left text-sm transition-colors cursor-pointer ${optStyle}`}
                              >
                                <span
                                  className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-mono-tabular font-semibold shrink-0 border ${
                                    isSelected
                                      ? "bg-sky-600 border-sky-600 text-white"
                                      : "bg-slate-50 border-slate-300 text-slate-700"
                                  }`}
                                >
                                  {isSelected ? <Check className="w-3.5 h-3.5" /> : opt.label}
                                </span>
                                <span className="leading-relaxed pt-0.5">
                                  <MathText text={opt.text} />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {(q.type === "fill_blank" || q.type === "short_answer") && (
                      <div className="mt-4 space-y-2 no-print">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-500 mr-1">快捷符号：</span>
                          {MATH_SYMBOLS.map((sym) => (
                            <button
                              key={sym}
                              type="button"
                              onClick={() => appendMathSymbol(q.id, sym)}
                              className="px-2 py-1 text-xs font-mono-tabular bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition-colors cursor-pointer"
                            >
                              {sym}
                            </button>
                          ))}
                        </div>

                        {q.type === "fill_blank" ? (
                          <input
                            type="text"
                            value={userAns}
                            onChange={(e) => setTextAnswer(q.id, e.target.value)}
                            placeholder="在此输入填空答案（如：1/2 或 √3/2 或 (-1, 2)）"
                            className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                          />
                        ) : (
                          <textarea
                            rows={4}
                            value={userAns}
                            onChange={(e) => setTextAnswer(q.id, e.target.value)}
                            placeholder="在此写出您的解题步骤或最终结论，可点击“AI 智能批改本题”检查思路..."
                            className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                          />
                        )}
                      </div>
                    )}

                    {/* Per-question Action Row */}
                    <div className="mt-4 flex flex-wrap items-center gap-3 no-print">
                      {q.hint && (
                        <button
                          type="button"
                          onClick={() => setShownHints((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                        >
                          <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
                          {shownHints[q.id] ? "收起思路提示" : "思路提示"}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setCheckedQuestions((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {isChecked ? "隐藏答案解析" : "核对答案与解析"}
                      </button>

                      {(q.type === "short_answer" || q.type === "fill_blank") && (
                        <button
                          type="button"
                          disabled={gradingQuestionId === q.id}
                          onClick={() => handleGradeSubjective(q)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg transition-colors cursor-pointer"
                        >
                          {gradingQuestionId === q.id ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              正在批改...
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5" />
                              AI 智能批改本题
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {gradingError[q.id] && (
                      <p className="mt-2 text-xs text-red-600">{gradingError[q.id]}</p>
                    )}

                    {/* Hint Box */}
                    {shownHints[q.id] && q.hint && (
                      <div className="mt-3 p-3.5 bg-amber-50/70 border border-amber-200 rounded-lg text-xs text-amber-950 leading-relaxed">
                        <strong className="font-semibold">解题思路提示：</strong>
                        <MathText text={q.hint} />
                      </div>
                    )}

                    {/* Answer & Explanation Panel */}
                    {isChecked && (
                      <div className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                        {/* Dual-coded status line */}
                        {(q.type === "single_choice" || q.type === "multiple_choice") && (
                          <div className="flex items-center gap-2 text-xs font-semibold">
                            {objCorrect === true ? (
                              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                                <CheckCircle2 className="w-4 h-4" />
                                ✓ 回答正确（+{q.score} 分）
                              </span>
                            ) : objCorrect === false ? (
                              <span className="inline-flex items-center gap-1.5 text-red-700">
                                <XCircle className="w-4 h-4" />
                                ✕ 回答有误（您的选择：{userAns} · 正确答案：{q.answer}）
                              </span>
                            ) : (
                              <span className="text-slate-700">尚未作答 · 标准答案：{q.answer}</span>
                            )}
                          </div>
                        )}

                        {subGrade && (
                          <div className="pb-2 border-b border-slate-200">
                            <div
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                                subGrade.isCorrect ? "text-emerald-700" : "text-amber-700"
                              }`}
                            >
                              {subGrade.isCorrect ? (
                                <CheckCircle2 className="w-4 h-4" />
                              ) : (
                                <XCircle className="w-4 h-4" />
                              )}
                              <span>
                                批改得分：{subGrade.scoreAwarded} / {q.score} 分
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-700 leading-relaxed">
                              <MathText text={subGrade.feedback} />
                            </p>
                          </div>
                        )}

                        <div className="text-xs text-slate-900">
                          <span className="font-semibold">标准答案：</span>
                          <MathText text={q.answer} />
                        </div>
                        <div className="text-xs text-slate-700 leading-relaxed">
                          <span className="font-semibold text-slate-900">详细解析：</span>
                          <MathText text={q.explanation} />
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            {/* Focus Mode Pagination or Bottom Submit Bar */}
            {viewMode === "focus" && paper.questions.length > 1 && (
              <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between no-print">
                <button
                  type="button"
                  disabled={focusIndex === 0}
                  onClick={() => setFocusIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  上一题
                </button>
                <span className="text-xs font-mono-tabular text-slate-600">
                  第 {focusIndex + 1} / {paper.questions.length} 题
                </span>
                <button
                  type="button"
                  disabled={focusIndex >= paper.questions.length - 1}
                  onClick={() => setFocusIndex((i) => Math.min(paper.questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                >
                  下一题
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="mt-6 pt-5 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 no-print">
              <span className="text-xs text-slate-500">
                完成作答后点击右侧按钮统一阅卷，也可随时单题核对。
              </span>
              {!isSubmitted ? (
                <button
                  type="button"
                  onClick={handleSubmitFullPaper}
                  className="px-6 py-2.5 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  提交整卷并核对解析
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleResetPaper}
                  className="px-5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  清空并重做本套试卷
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
