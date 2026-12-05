import React, { useState } from "react";
import { Check, Globe, Plus, RefreshCw, Trash2 } from "lucide-react";
import type { HomeworkSite, SiteCategory } from "../types";

interface SiteSelectorPanelProps {
  sites: HomeworkSite[];
  selectedIds: string[];
  onToggleSite: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onClearAll: () => void;
  onAddCustomSite: (name: string, domain: string) => void;
  onRemoveCustomSite: (id: string) => void;
  onDiscoverMore: () => Promise<void>;
  isDiscovering: boolean;
  discoverMessage: string | null;
}

const CATEGORIES: ("全部" | SiteCategory)[] = ["全部", "综合题库", "免费试卷", "名校真题", "解析答疑", "自定义"];
const STAGES = ["全部学段", "小学", "初中", "高中"];

export const SiteSelectorPanel: React.FC<SiteSelectorPanelProps> = ({
  sites,
  selectedIds,
  onToggleSite,
  onSelectAll,
  onClearAll,
  onAddCustomSite,
  onRemoveCustomSite,
  onDiscoverMore,
  isDiscovering,
  discoverMessage,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<"全部" | SiteCategory>("全部");
  const [stageFilter, setStageFilter] = useState<string>("全部学段");
  const [showAddForm, setShowAddForm] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customDomain, setCustomDomain] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const filteredSites = sites.filter((site) => {
    const matchCategory = categoryFilter === "全部" || site.category === categoryFilter;
    const matchStage = stageFilter === "全部学段" || site.stages.includes(stageFilter);
    return matchCategory && matchStage;
  });

  const selectedSet = new Set(selectedIds);
  const filteredIds = filteredSites.map((s) => s.id);
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedSet.has(id));

  const handleSelectFree = () => {
    const freeIds = sites.filter((s) => s.isFreeFriendly).map((s) => s.id);
    onSelectAll(freeIds);
  };

  const handleToggleFiltered = () => {
    if (allFilteredSelected) {
      const remaining = selectedIds.filter((id) => !filteredIds.includes(id));
      onSelectAll(remaining);
    } else {
      const merged = Array.from(new Set([...selectedIds, ...filteredIds]));
      onSelectAll(merged);
    }
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = customName.trim();
    const cleanDomain = customDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");

    if (!cleanName) {
      setFormError("请输入网站名称");
      return;
    }
    if (!cleanDomain || !cleanDomain.includes(".")) {
      setFormError("请输入有效的网站域名，例如 example.com");
      return;
    }
    setFormError(null);
    onAddCustomSite(cleanName, cleanDomain);
    setCustomName("");
    setCustomDomain("");
    setShowAddForm(false);
  };

  return (
    <section id="sites-section" className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 tracking-tight">
            01. 选择目标作业与试卷网站
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            已收录全国 <span className="tabular-nums font-medium text-slate-900">{sites.length}</span> 家知名作业与题库站点，支持单选或多选协同检索（当前已选{" "}
            <span className="tabular-nums font-semibold text-sky-700">{selectedIds.length}</span> 个）。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleFiltered}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {allFilteredSelected ? "取消全选当前" : "全选当前"}
          </button>
          <button
            type="button"
            onClick={handleSelectFree}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            仅选免费试卷站
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 px-2 py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            清空
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:border-slate-400 bg-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            添加自定义网站
          </button>
          <button
            type="button"
            onClick={onDiscoverMore}
            disabled={isDiscovering}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isDiscovering ? "animate-spin" : ""}`} />
            {isDiscovering ? "正在全网搜寻..." : "全网发现更多网站"}
          </button>
        </div>
      </div>

      {/* Filter Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === cat
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {STAGES.map((stage) => (
            <button
              key={stage}
              type="button"
              onClick={() => setStageFilter(stage)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                stageFilter === stage
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {stage}
            </button>
          ))}
        </div>
      </div>

      {discoverMessage && (
        <div className="mb-4 px-4 py-2.5 text-xs text-sky-900 bg-sky-50 border border-sky-200 rounded-lg">
          {discoverMessage}
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="mb-5 p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row items-start sm:items-end gap-3"
        >
          <div className="w-full sm:w-48">
            <label className="block text-xs font-medium text-slate-700 mb-1">网站名称</label>
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="例如：无忧考网"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
            />
          </div>
          <div className="w-full sm:flex-1">
            <label className="block text-xs font-medium text-slate-700 mb-1">网站域名</label>
            <input
              type="text"
              value={customDomain}
              onChange={(e) => setCustomDomain(e.target.value)}
              placeholder="例如：51test.net"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              确认添加并选中
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setFormError(null);
              }}
              className="px-3 py-2 text-sm text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
            >
              取消
            </button>
          </div>
          {formError && <p className="text-xs text-red-600 sm:self-center">{formError}</p>}
        </form>
      )}

      {/* Website Multi-Select Grid */}
      {filteredSites.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500">
          当前筛选条件下暂无网站，请切换分类或学段查看。
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredSites.map((site) => {
            const isSelected = selectedSet.has(site.id);
            return (
              <div
                key={site.id}
                role="checkbox"
                aria-checked={isSelected}
                tabIndex={0}
                onClick={() => onToggleSite(site.id)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    onToggleSite(site.id);
                  }
                }}
                className={`group relative flex flex-col justify-between p-4 rounded-lg border text-left transition-all duration-150 cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                  isSelected
                    ? "border-sky-600 bg-sky-50/50"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 truncate">{site.name}</h3>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 font-mono-tabular truncate">
                        <Globe className="w-3 h-3 shrink-0 text-slate-400" />
                        <span className="truncate">{site.domain}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {site.isCustom && (
                        <button
                          type="button"
                          aria-label={`删除自定义网站 ${site.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveCustomSite(site.id);
                          }}
                          className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <span
                        className={`w-5 h-5 rounded flex items-center justify-center border transition-colors ${
                          isSelected
                            ? "bg-sky-600 border-sky-600 text-white"
                            : "bg-white border-slate-300 text-transparent group-hover:border-slate-400"
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </span>
                    </div>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-slate-600 line-clamp-2">
                    {site.description}
                  </p>
                </div>

                {/* Unboxed metadata line per zero-pill discipline */}
                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center gap-1.5 text-[11px] text-slate-500 truncate">
                  <span className="font-medium text-slate-700">{site.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{site.stages.join("/")}</span>
                  {site.isFreeFriendly && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-700 font-medium">含免费资源</span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
