import React, { useEffect, useState } from "react";
import { SiteSelectorPanel } from "./components/SiteSelectorPanel";
import { SearchStudio } from "./components/SearchStudio";
import { ExamWorkspace } from "./components/ExamWorkspace";
import { MistakeNotebook } from "./components/MistakeNotebook";
import { fetchJsonSafely } from "./utils/fetchJson";
import type {
  DiscoveredResource,
  ExamPaper,
  ExamQuestion,
  HomeworkSite,
  QuestionFigureSpec,
  SavedMistake,
  SearchMode,
} from "./types";

const STORAGE_CUSTOM_SITES = "zhijuan_custom_sites_v1";
const STORAGE_SELECTED_IDS = "zhijuan_selected_site_ids_v1";
const STORAGE_SAVED_PAPERS = "zhijuan_saved_papers_v1";
const STORAGE_MISTAKES = "zhijuan_mistakes_v1";

function loadJsonFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<"study" | "mistakes">("study");
  const [sites, setSites] = useState<HomeworkSite[]>([]);
  const [selectedSiteIds, setSelectedSiteIds] = useState<string[]>(() =>
    loadJsonFromStorage<string[]>(STORAGE_SELECTED_IDS, ["zxxk", "zujuan", "jyeoo", "shijuan1", "21cnjy"])
  );

  const [mode, setMode] = useState<SearchMode>("paper");
  const [query, setQuery] = useState("");
  const [questionCount, setQuestionCount] = useState<number | "all">("all");

  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoverMessage, setDiscoverMessage] = useState<string | null>(null);

  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingPaper, setIsLoadingPaper] = useState(false);
  const [isHydratingFigures, setIsHydratingFigures] = useState(false);
  const [progressStage, setProgressStage] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [resources, setResources] = useState<DiscoveredResource[]>([]);
  const [searchSummary, setSearchSummary] = useState<string>("");
  const [activeResourceId, setActiveResourceId] = useState<string | null>(null);
  const [activePaper, setActivePaper] = useState<ExamPaper | null>(null);

  const [savedPapers, setSavedPapers] = useState<ExamPaper[]>(() =>
    loadJsonFromStorage<ExamPaper[]>(STORAGE_SAVED_PAPERS, [])
  );
  const [mistakes, setMistakes] = useState<SavedMistake[]>(() =>
    loadJsonFromStorage<SavedMistake[]>(STORAGE_MISTAKES, [])
  );

  // Load curated default sites + merge custom/discovered sites from localStorage
  useEffect(() => {
    let cancelled = false;
    async function initSites() {
      const customOrDiscovered = loadJsonFromStorage<HomeworkSite[]>(STORAGE_CUSTOM_SITES, []);
      try {
        const data = await fetchJsonSafely<{ sites?: HomeworkSite[] }>("/api/sites/default");
        if (cancelled) return;
        const defaults: HomeworkSite[] = Array.isArray(data?.sites) ? data.sites : [];
        const existingDomains = new Set(defaults.map((d) => d.domain));
        const merged = [
          ...defaults,
          ...customOrDiscovered.filter((c) => !existingDomains.has(c.domain)),
        ];
        setSites(merged);
      } catch {
        if (!cancelled) {
          setSites(customOrDiscovered);
        }
      }
    }
    initSites();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist user selections
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SELECTED_IDS, JSON.stringify(selectedSiteIds));
    } catch {
      // ignore storage quota errors
    }
  }, [selectedSiteIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SAVED_PAPERS, JSON.stringify(savedPapers.slice(0, 10)));
    } catch {
      // ignore
    }
  }, [savedPapers]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MISTAKES, JSON.stringify(mistakes));
    } catch {
      // ignore
    }
  }, [mistakes]);

  const persistExtraSites = (updatedSites: HomeworkSite[]) => {
    const extra = updatedSites.filter((s) => s.isCustom || s.id.startsWith("disc-"));
    try {
      localStorage.setItem(STORAGE_CUSTOM_SITES, JSON.stringify(extra));
    } catch {
      // ignore
    }
  };

  const selectedSites = sites.filter((s) => selectedSiteIds.includes(s.id));

  const handleToggleSite = (id: string) => {
    setSelectedSiteIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (ids: string[]) => {
    setSelectedSiteIds(ids);
  };

  const handleClearAllSites = () => {
    setSelectedSiteIds([]);
  };

  const handleAddCustomSite = (name: string, domain: string) => {
    const existing = sites.find((s) => s.domain === domain);
    if (existing) {
      if (!selectedSiteIds.includes(existing.id)) {
        setSelectedSiteIds((prev) => [...prev, existing.id]);
      }
      setDiscoverMessage(`网站「${existing.name}」(${existing.domain}) 已在列表中，已为您自动勾选。`);
      return;
    }

    const newSite: HomeworkSite = {
      id: `custom-${Date.now()}`,
      name,
      domain,
      category: "自定义",
      stages: ["小学", "初中", "高中"],
      description: `用户自定义添加的作业与试题网站 (${domain})`,
      isFreeFriendly: true,
      isCustom: true,
    };
    const nextSites = [newSite, ...sites];
    setSites(nextSites);
    persistExtraSites(nextSites);
    setSelectedSiteIds((prev) => [newSite.id, ...prev]);
    setDiscoverMessage(`已添加自定义网站「${name}」并默认勾选。`);
  };

  const handleRemoveCustomSite = (id: string) => {
    const nextSites = sites.filter((s) => s.id !== id);
    setSites(nextSites);
    persistExtraSites(nextSites);
    setSelectedSiteIds((prev) => prev.filter((sid) => sid !== id));
  };

  const handleDiscoverMoreSites = async () => {
    setIsDiscovering(true);
    setDiscoverMessage(null);
    try {
      const data = await fetchJsonSafely<{ sites?: HomeworkSite[] }>("/api/sites/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          existingDomains: sites.map((s) => s.domain),
        }),
      });
      const newSites: HomeworkSite[] = Array.isArray(data?.sites) ? data.sites : [];
      if (newSites.length === 0) {
        setDiscoverMessage("暂未发现新的未收录作业网站，您也可以通过“添加自定义网站”手动补充。");
      } else {
        const nextSites = [...sites, ...newSites];
        setSites(nextSites);
        persistExtraSites(nextSites);
        setDiscoverMessage(
          `已从全网新增发现 ${newSites.length} 个知名作业网站：${newSites.map((s) => s.name).join("、")}。`
        );
      }
    } catch (err) {
      setDiscoverMessage(err instanceof Error ? err.message : "全网发现网站失败，请稍后重试。");
    } finally {
      setIsDiscovering(false);
    }
  };

  const hydratePaperFigures = async (paper: ExamPaper) => {
    const missing = paper.questions.filter(
      (q) => q.hasFigure && !q.imageUrl && (!q.figureSpec || q.figureSpec.primitives.length === 0)
    );
    if (missing.length === 0) return;

    setIsHydratingFigures(true);
    try {
      const chunks: ExamQuestion[][] = [];
      for (let i = 0; i < missing.length; i += 4) {
        chunks.push(missing.slice(i, i + 4));
      }

      const mergedFigures: Record<number, QuestionFigureSpec> = {};
      for (const chunk of chunks) {
        try {
          const resp = await fetchJsonSafely<{ figures?: Record<number, QuestionFigureSpec> }>(
            "/api/generate-figures",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                questions: chunk.map((q) => ({
                  number: q.number,
                  stem: q.stem,
                  knowledgePoint: q.knowledgePoint,
                  imageAlt: q.imageAlt,
                })),
              }),
            }
          );
          if (resp?.figures) {
            Object.assign(mergedFigures, resp.figures);
          }
        } catch {
          // Continue hydrating remaining chunks even if one chunk fails
        }
      }

      if (Object.keys(mergedFigures).length > 0) {
        const applyFigures = (target: ExamPaper): ExamPaper => ({
          ...target,
          questions: target.questions.map((q) => {
            const spec = mergedFigures[q.number];
            return spec ? { ...q, figureSpec: spec } : q;
          }),
        });

        setActivePaper((prev) => (prev && prev.id === paper.id ? applyFigures(prev) : prev));
        setSavedPapers((prev) => prev.map((p) => (p.id === paper.id ? applyFigures(p) : p)));
      }
    } finally {
      setIsHydratingFigures(false);
    }
  };

  const downloadAndParsePaper = async (
    targetQuery: string,
    targetMode: SearchMode,
    primaryResource: DiscoveredResource | undefined,
    allResources: DiscoveredResource[],
    summaryText: string
  ) => {
    setIsLoadingPaper(true);
    try {
      const extractData = await fetchJsonSafely<{ paper: ExamPaper }>("/api/extract-paper", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: targetQuery,
          mode: targetMode,
          resource: primaryResource,
          allResources,
          searchSummary: summaryText,
          selectedSites: selectedSites.map((s) => ({ name: s.name, domain: s.domain })),
          questionCount,
          deferFigures: true,
        }),
      });
      const paper: ExamPaper = extractData.paper;
      setActivePaper(paper);
      setActiveResourceId(primaryResource?.id || null);
      setSavedPapers((prev) => [paper, ...prev.filter((p) => p.title !== paper.title)].slice(0, 10));

      setTimeout(() => {
        const el = document.getElementById("workspace-section");
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 120);

      void hydratePaperFigures(paper);
    } finally {
      setIsLoadingPaper(false);
    }
  };

  const handleSubmitSearch = async (overrideQuery?: string, overrideMode?: SearchMode) => {
    const activeQuery = (overrideQuery ?? query).trim();
    const activeMode = overrideMode ?? mode;

    if (!activeQuery) {
      setSearchError("请先输入想要查找的试卷名称或知识点，例如“高一数学必修一期末试卷”。");
      return;
    }
    if (selectedSites.length === 0) {
      setSearchError("请先在上方列表中至少勾选 1 个目标作业网站。");
      return;
    }

    setActiveTab("study");
    setSearchError(null);
    setIsSearching(true);
    setProgressStage(
      `1/2 正在前往所选的 ${selectedSites.length} 个网站检索「${activeQuery}」...`
    );

    try {
      const searchData = await fetchJsonSafely<{
        resources?: DiscoveredResource[];
        searchSummary?: string;
      }>("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: activeQuery,
          mode: activeMode,
          sites: selectedSites.map((s) => ({ name: s.name, domain: s.domain })),
        }),
      });

      const found: DiscoveredResource[] = Array.isArray(searchData?.resources)
        ? searchData.resources
        : [];
      const summaryText = typeof searchData?.searchSummary === "string" ? searchData.searchSummary : "";
      setResources(found);
      setSearchSummary(summaryText);

      setProgressStage(
        found.length > 0
          ? `2/2 已从所选网站找到 ${found.length} 份相关资源，正在完整下载并解析「${found[0].title}」...`
          : `2/2 正在结合所选网站题库完整整理并载入「${activeQuery}」试题...`
      );

      await downloadAndParsePaper(activeQuery, activeMode, found[0], found, summaryText);
      setProgressStage(null);
    } catch (err) {
      setProgressStage(null);
      setSearchError(err instanceof Error ? err.message : "搜卷失败，请稍后重试。");
    } finally {
      setIsSearching(false);
    }
  };

  const handleLoadSpecificResource = async (res: DiscoveredResource) => {
    if (isLoadingPaper || isSearching) return;
    setSearchError(null);
    setProgressStage(`正在完整下载并解析「${res.title}」...`);
    try {
      await downloadAndParsePaper(query.trim() || res.title, mode, res, resources, searchSummary);
      setProgressStage(null);
    } catch (err) {
      setProgressStage(null);
      setSearchError(err instanceof Error ? err.message : "载入该资源失败，请重试。");
    }
  };

  const handleToggleMistake = (question: ExamQuestion, paper: ExamPaper, userAnswer?: string) => {
    setMistakes((prev) => {
      const exists = prev.some((m) => m.question.id === question.id);
      if (exists) {
        return prev.filter((m) => m.question.id !== question.id);
      }
      const nextItem: SavedMistake = {
        id: `mistake-${question.id}`,
        savedAt: new Date().toISOString(),
        paperTitle: paper.title,
        subject: paper.subject,
        question,
        userAnswer,
      };
      return [nextItem, ...prev];
    });
  };

  const scrollToSection = (sectionId: string) => {
    setActiveTab("study");
    setTimeout(() => {
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 50);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("study");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            知卷学堂
          </a>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => scrollToSection("sites-section")}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              网站题库
            </button>
            <button
              type="button"
              onClick={() => scrollToSection("search-section")}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              搜卷中心
            </button>
            <button
              type="button"
              onClick={() => scrollToSection("workspace-section")}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              在线做题
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("mistakes")}
              className={`hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === "mistakes" ? "text-sky-700 font-semibold" : ""
              }`}
            >
              错题本 ({mistakes.length})
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                if (activeTab === "mistakes") {
                  setActiveTab("study");
                } else {
                  scrollToSection("search-section");
                }
              }}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {activeTab === "mistakes" ? "返回做题台" : "立即搜卷"}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-8 space-y-6">
        {activeTab === "mistakes" ? (
          <MistakeNotebook
            mistakes={mistakes}
            onRemoveMistake={(qId) => setMistakes((prev) => prev.filter((m) => m.question.id !== qId))}
            onClearAll={() => setMistakes([])}
            onBackToStudy={() => setActiveTab("study")}
          />
        ) : (
          <>
            {/* Compact Hero Lead */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div>
                <h1
                  className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight"
                  style={{ textWrap: "balance" }}
                >
                  全国知名作业网站聚合搜卷与在线做题平台
                </h1>
                <p className="mt-1.5 text-sm text-slate-600 max-w-3xl">
                  自由单选或多选目标题库网站，输入想找的期末试卷或知识点（如“数学必修一期末试卷”“三角函数知识点”），自动检索下载并转化为可作答、可批改的在线试卷。
                </p>
              </div>
              <div className="md:hidden flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab("mistakes")}
                  className="text-sky-700 font-medium underline underline-offset-4 cursor-pointer"
                >
                  查看错题本 ({mistakes.length})
                </button>
              </div>
            </div>

            <SiteSelectorPanel
              sites={sites}
              selectedIds={selectedSiteIds}
              onToggleSite={handleToggleSite}
              onSelectAll={handleSelectAll}
              onClearAll={handleClearAllSites}
              onAddCustomSite={handleAddCustomSite}
              onRemoveCustomSite={handleRemoveCustomSite}
              onDiscoverMore={handleDiscoverMoreSites}
              isDiscovering={isDiscovering}
              discoverMessage={discoverMessage}
            />

            <SearchStudio
              mode={mode}
              onModeChange={setMode}
              query={query}
              onQueryChange={setQuery}
              questionCount={questionCount}
              onQuestionCountChange={setQuestionCount}
              selectedSites={selectedSites}
              onSubmitSearch={handleSubmitSearch}
              isSearching={isSearching}
              progressStage={progressStage}
              errorMessage={searchError}
            />

            <ExamWorkspace
              resources={resources}
              activeResourceId={activeResourceId}
              paper={activePaper}
              savedPapers={savedPapers}
              mistakes={mistakes}
              isLoadingPaper={isLoadingPaper}
              isHydratingFigures={isHydratingFigures}
              onLoadResource={handleLoadSpecificResource}
              onSelectSavedPaper={(sp) => setActivePaper(sp)}
              onToggleMistake={handleToggleMistake}
            />
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12 no-print">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>知卷学堂 · 多站点试卷检索与在线做题工作台</span>
          <span>支持数学公式渲染、整卷自动批改、Markdown 导出及本地错题本沉淀</span>
        </div>
      </footer>
    </div>
  );
}
